import type { Probe } from "./probe";

export interface Scenario {
  id: string;
  title: string;
  proves: string;
  run: (p: Probe) => Promise<void>;
}

const HOLD = 15; // seconds, for the timer scenarios

// Every scenario runs against the real stack: Go server, Temporal, worker.
export const scenarios: Scenario[] = [
  {
    id: "happy", title: "Happy path", proves: "Hold 2 seats, pay, and the flight shows them BOOKED.",
    run: async (p) => {
      const [a, b] = await p.freeSeats(2);
      const order = await p.newOrder();
      p.check("seats held", (await p.hold(order, [a, b])).status === 200);
      p.check("payment accepted", (await p.pay(order, "12345")).status === 202);
      const end = await p.untilFinal(order);
      p.check("order CONFIRMED", end.status === "CONFIRMED", end.status);
      p.check(`${a} and ${b} BOOKED on the flight`, (await p.seat(a)) === "BOOKED" && (await p.seat(b)) === "BOOKED");
    },
  },
  {
    id: "race", title: "Seat race", proves: "10 orders grab one seat at the same instant; exactly one wins.",
    run: async (p) => {
      const [seat] = await p.freeSeats(1);
      const orders = await Promise.all(Array.from({ length: 10 }, () => p.newOrder()));
      const codes = (await Promise.all(orders.map((o) => p.hold(o, [seat])))).map((r) => r.status);
      p.check("exactly one 200", codes.filter((c) => c === 200).length === 1, codes.join(" "));
      p.check("nine 409 seats taken", codes.filter((c) => c === 409).length === 9, codes.join(" "));
    },
  },
  {
    id: "conflict", title: "Change to a taken seat", proves: "A rejected seat change keeps the seats you had.",
    run: async (p) => {
      const [x, y] = await p.freeSeats(2);
      const [a, b] = [await p.newOrder(), await p.newOrder()];
      await p.hold(a, [x]);
      await p.hold(b, [y]);
      p.check(`B asking for ${x} gets 409`, (await p.hold(b, [y, x])).status === 409);
      const seats = (await p.order(b)).seats.join();
      p.check(`B still holds ${y}`, seats === y, seats);
    },
  },
  {
    id: "input", title: "Bad input", proves: "Invalid requests are rejected before reaching the flight or the gateway.",
    run: async (p) => {
      const [seat] = await p.freeSeats(1);
      const order = await p.newOrder();
      p.check("pay before seats → 409", (await p.pay(order, "12345")).status === 409);
      p.check("unknown seat → 400", (await p.hold(order, ["99Z"])).status === 400);
      await p.hold(order, [seat]);
      p.check("code 12a45 → 400", (await p.pay(order, "12a45")).status === 400);
      const status = (await p.order(order)).status;
      p.check("order still SEATS_HELD", status === "SEATS_HELD", status);
    },
  },
  {
    id: "double", title: "Double pay", proves: "Two Pay clicks at once: one accepted, one rejected, one charge.",
    run: async (p) => {
      const [seat] = await p.freeSeats(1);
      const order = await p.newOrder();
      await p.hold(order, [seat]);
      const codes = (await Promise.all([p.pay(order, "12345"), p.pay(order, "12345")])).map((r) => r.status).sort();
      p.check("one 202, one 409", codes.join() === "202,409", codes.join());
      const end = await p.untilFinal(order);
      p.check("order CONFIRMED", end.status === "CONFIRMED", end.status);
    },
  },
  {
    id: "declined", title: "Payment declined 3×", proves: "Sandbox code 00000 declines every attempt; the seat goes back.",
    run: async (p) => {
      const [seat] = await p.freeSeats(1);
      const order = await p.newOrder();
      await p.hold(order, [seat]);
      p.check("payment accepted", (await p.pay(order, "00000")).status === 202);
      const end = await p.untilFinal(order);
      p.check("order PAYMENT_FAILED after 3 attempts", end.status === "PAYMENT_FAILED" && !!end.failureReason?.includes("3 attempts"), end.status);
      p.check(`${seat} AVAILABLE again`, (await p.seat(seat)) === "AVAILABLE");
    },
  },
  {
    id: "timeout", title: "Gateway hangs", proves: "Sandbox code 99999 never answers: 3 attempts time out inside the 10 s budget.",
    run: async (p) => {
      const [seat] = await p.freeSeats(1);
      const order = await p.newOrder();
      await p.hold(order, [seat]);
      const t0 = p.elapsed();
      await p.pay(order, "99999");
      const end = await p.untilFinal(order);
      const took = p.elapsed() - t0;
      p.check("order PAYMENT_FAILED", end.status === "PAYMENT_FAILED", end.status);
      p.check("gave up after about 10 s", took > 8 && took < 14, `${took.toFixed(1)} s`);
    },
  },
  {
    id: "expiry", title: "Hold expires", proves: `A ${HOLD} s hold runs out and the order releases its seat.`,
    run: async (p) => {
      const [seat] = await p.freeSeats(1);
      const order = await p.newOrder(HOLD);
      const t0 = p.elapsed();
      await p.hold(order, [seat]);
      const end = await p.untilFinal(order);
      const took = p.elapsed() - t0;
      p.check("order EXPIRED", end.status === "EXPIRED", end.status);
      p.check(`after about ${HOLD} s`, Math.abs(took - HOLD) < 3, `${took.toFixed(1)} s`);
      p.check(`${seat} AVAILABLE again`, (await p.seat(seat)) === "AVAILABLE");
    },
  },
  {
    id: "reset", title: "Seat change resets the timer", proves: `Changing seats at 8 s moves expiry from ${HOLD} s to ${8 + HOLD} s.`,
    run: async (p) => {
      const [a, b] = await p.freeSeats(2);
      const order = await p.newOrder(HOLD);
      const t0 = p.elapsed();
      await p.hold(order, [a]);
      await p.wait(8);
      await p.hold(order, [b]);
      await p.wait(HOLD + 3 - 8);
      const status = (await p.order(order)).status;
      p.check(`still held at ${HOLD + 3} s`, status === "SEATS_HELD", status);
      const end = await p.untilFinal(order);
      const took = p.elapsed() - t0;
      p.check(`EXPIRED at about ${8 + HOLD} s`, end.status === "EXPIRED" && Math.abs(took - 8 - HOLD) < 3, `${end.status} at ${took.toFixed(1)} s`);
    },
  },
];
