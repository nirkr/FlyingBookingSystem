import { api, http } from "../api";
import { isFinal, type ApiError, type OrderState, type SeatID, type SeatStatus } from "../types";

export interface LogLine {
  at: number;
  kind: "call" | "check" | "note";
  text: string;
  ok?: boolean;
  link?: string;
}

const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const short = (text: string) => text.replace(uuid, (id) => `${id.slice(0, 8)}…`);
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

export const temporalLink = (orderId: string) =>
  `${location.protocol}//${location.hostname}:8233/namespaces/default/workflows/order-${orderId}`;

// Probe drives one scenario against the live API and records every call and check.
export class Probe {
  private readonly start = performance.now();
  failed = false;

  constructor(readonly flightId: string, private readonly emit: (line: LogLine) => void) {}

  elapsed() {
    return (performance.now() - this.start) / 1000;
  }

  note(text: string, link?: string) {
    this.emit({ at: this.elapsed(), kind: "note", text: short(text), link });
  }

  check(text: string, ok: boolean, got?: unknown) {
    this.failed ||= !ok;
    this.emit({ at: this.elapsed(), kind: "check", text: ok || got === undefined ? text : `${text} (got ${got})`, ok });
  }

  async call<T>(method: string, path: string, body?: unknown) {
    const res = await http<T>(method, path, body);
    const reason = res.status >= 400 ? ` · ${(res.body as ApiError).error}` : "";
    this.emit({ at: this.elapsed(), kind: "call", text: short(`${method} ${path} → ${res.status}${reason}`) });
    return res;
  }

  async newOrder(holdSeconds?: number) {
    const { body } = await this.call<{ orderId: string }>("POST", "/api/orders", { flightId: this.flightId, holdSeconds });
    this.note(`order ${body.orderId}`, temporalLink(body.orderId));
    return body.orderId;
  }

  hold = (orderId: string, seats: SeatID[]) => this.call<OrderState>("PUT", `/api/orders/${orderId}/seats`, { seats });

  pay = (orderId: string, code: string) => this.call<OrderState>("POST", `/api/orders/${orderId}/pay`, { code });

  order = (orderId: string) => api.order(orderId);

  async seat(id: SeatID): Promise<SeatStatus | undefined> {
    return (await api.seatMap(this.flightId)).seats[id]?.status;
  }

  // freeSeats picks random available seats so repeated runs don't collide.
  async freeSeats(n: number): Promise<SeatID[]> {
    const { seats } = await api.seatMap(this.flightId);
    const free = Object.keys(seats).filter((id) => seats[id].status === "AVAILABLE");
    return free.sort(() => Math.random() - 0.5).slice(0, n);
  }

  // untilFinal follows the order's SSE stream, like the app, until it ends.
  untilFinal(orderId: string, timeoutS = 40) {
    return new Promise<OrderState>((resolve, reject) => {
      const source = new EventSource(api.orderEventsUrl(orderId));
      const timer = setTimeout(() => { source.close(); reject(new Error(`order not final after ${timeoutS} s`)); }, timeoutS * 1000);
      source.addEventListener("update", (e) => {
        const state = JSON.parse((e as MessageEvent).data) as OrderState;
        if (!isFinal(state.status)) return;
        source.close();
        clearTimeout(timer);
        this.note(`order is ${state.status}${state.failureReason ? `: ${state.failureReason}` : ""}`);
        resolve(state);
      });
    });
  }

  wait = sleep;
}
