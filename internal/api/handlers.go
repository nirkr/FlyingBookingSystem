// Package api is the REST and SSE layer: it turns HTTP requests into Temporal starts, queries and updates.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
	enumspb "go.temporal.io/api/enums/v1"
	"go.temporal.io/api/serviceerror"
	"go.temporal.io/sdk/client"

	"github.com/nirkr/FlyingBookingSystem/internal/booking"
	"github.com/nirkr/FlyingBookingSystem/internal/seed"
	"github.com/nirkr/FlyingBookingSystem/internal/workflows"
)

type Server struct {
	temporal client.Client
	hold     time.Duration
}

func NewServer(c client.Client, hold time.Duration) *Server {
	return &Server{temporal: c, hold: hold}
}

func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/flights", s.listFlights)
	mux.HandleFunc("GET /api/flights/{id}/seats", s.getSeatMap)
	mux.HandleFunc("GET /api/flights/{id}/seats/events", s.streamSeatMap)
	mux.HandleFunc("POST /api/orders", s.createOrder)
	mux.HandleFunc("GET /api/orders/{id}", s.getOrder)
	mux.HandleFunc("GET /api/orders/{id}/events", s.streamOrder)
	mux.HandleFunc("PUT /api/orders/{id}/seats", s.updateSeats)
	mux.HandleFunc("POST /api/orders/{id}/pay", s.pay)
	return mux
}

// EnsureFlights starts one FlightWorkflow per catalog flight, reusing any that already run.
func (s *Server) EnsureFlights(ctx context.Context) error {
	for _, f := range seed.Flights {
		opts := client.StartWorkflowOptions{
			ID:                       booking.FlightWorkflowID(f.ID),
			TaskQueue:                booking.TaskQueue,
			WorkflowIDConflictPolicy: enumspb.WORKFLOW_ID_CONFLICT_POLICY_USE_EXISTING,
		}
		state := booking.FlightState{FlightID: f.ID, Seats: booking.NewSeatMap(f)}
		if _, err := s.temporal.ExecuteWorkflow(ctx, opts, workflows.FlightWorkflow, state); err != nil {
			return fmt.Errorf("start flight %s: %w", f.ID, err)
		}
	}
	return nil
}

type createOrderRequest struct {
	FlightID string `json:"flightId"`
}

type createOrderResponse struct {
	OrderID string `json:"orderId"`
}

type seatsRequest struct {
	Seats []booking.SeatID `json:"seats"`
}

type payRequest struct {
	Code string `json:"code"`
}

func (s *Server) listFlights(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, seed.Flights)
}

func (s *Server) getSeatMap(w http.ResponseWriter, r *http.Request) {
	state, err := s.seatMap(r.Context(), r.PathValue("id"))
	respond(w, http.StatusOK, state, err)
}

func (s *Server) streamSeatMap(w http.ResponseWriter, r *http.Request) {
	streamSSE(w, r, func(ctx context.Context) (snapshot[booking.FlightState], error) {
		state, err := s.seatMap(ctx, r.PathValue("id"))
		return snapshot[booking.FlightState]{value: state, version: state.Version}, err
	})
}

func (s *Server) createOrder(w http.ResponseWriter, r *http.Request) {
	req, err := decode[createOrderRequest](r)
	if err != nil {
		writeError(w, err)
		return
	}
	if _, ok := seed.FindFlight(req.FlightID); !ok {
		writeError(w, booking.NewError(booking.ErrTypeInvalidRequest, "unknown flight %q", req.FlightID))
		return
	}
	in := booking.OrderInput{OrderID: uuid.NewString(), FlightID: req.FlightID, HoldDuration: s.hold}
	opts := client.StartWorkflowOptions{ID: booking.OrderWorkflowID(in.OrderID), TaskQueue: booking.TaskQueue}
	_, err = s.temporal.ExecuteWorkflow(r.Context(), opts, workflows.OrderWorkflow, in)
	respond(w, http.StatusCreated, createOrderResponse{OrderID: in.OrderID}, err)
}

func (s *Server) getOrder(w http.ResponseWriter, r *http.Request) {
	state, err := s.order(r.Context(), r.PathValue("id"))
	respond(w, http.StatusOK, state, err)
}

func (s *Server) streamOrder(w http.ResponseWriter, r *http.Request) {
	streamSSE(w, r, func(ctx context.Context) (snapshot[booking.OrderState], error) {
		state, err := s.order(ctx, r.PathValue("id"))
		return snapshot[booking.OrderState]{value: state, version: state.Version, final: state.Status.IsFinal()}, err
	})
}

func (s *Server) updateSeats(w http.ResponseWriter, r *http.Request) {
	req, err := decode[seatsRequest](r)
	if err != nil {
		writeError(w, err)
		return
	}
	state, err := s.updateOrder(r.Context(), r.PathValue("id"), booking.UpdateOrderSeats, req.Seats)
	respond(w, http.StatusOK, state, err)
}

func (s *Server) pay(w http.ResponseWriter, r *http.Request) {
	req, err := decode[payRequest](r)
	if err != nil {
		writeError(w, err)
		return
	}
	state, err := s.updateOrder(r.Context(), r.PathValue("id"), booking.UpdatePay, req.Code)
	respond(w, http.StatusAccepted, state, err)
}

// updateOrder sends an order update; a finished order is reported as an invalid state rather than not found.
func (s *Server) updateOrder(ctx context.Context, orderID, name string, arg any) (booking.OrderState, error) {
	state, err := update[booking.OrderState](ctx, s.temporal, booking.OrderWorkflowID(orderID), name, arg)
	if _, notFound := errors.AsType[*serviceerror.NotFound](err); !notFound {
		return state, err
	}
	current, queryErr := s.order(ctx, orderID)
	if queryErr != nil {
		return state, err
	}
	return current, booking.NewError(booking.ErrTypeInvalidState, "order is %s", current.Status)
}

func (s *Server) seatMap(ctx context.Context, flightID string) (booking.FlightState, error) {
	return query[booking.FlightState](ctx, s.temporal, booking.FlightWorkflowID(flightID), booking.QuerySeatMap)
}

func (s *Server) order(ctx context.Context, orderID string) (booking.OrderState, error) {
	return query[booking.OrderState](ctx, s.temporal, booking.OrderWorkflowID(orderID), booking.QueryOrderStatus)
}

func query[T any](ctx context.Context, c client.Client, workflowID, name string) (T, error) {
	var out T
	val, err := c.QueryWorkflow(ctx, workflowID, "", name)
	if err != nil {
		return out, err
	}
	return out, val.Get(&out)
}

// update sends a Temporal Update and waits for its result.
func update[T any](ctx context.Context, c client.Client, workflowID, name string, arg any) (T, error) {
	var out T
	handle, err := c.UpdateWorkflow(ctx, client.UpdateWorkflowOptions{
		WorkflowID:   workflowID,
		UpdateName:   name,
		Args:         []any{arg},
		WaitForStage: client.WorkflowUpdateStageCompleted,
	})
	if err != nil {
		return out, err
	}
	return out, handle.Get(ctx, &out)
}

func decode[T any](r *http.Request) (T, error) {
	var out T
	if err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<16)).Decode(&out); err != nil {
		return out, booking.NewError(booking.ErrTypeInvalidRequest, "invalid JSON body: %v", err)
	}
	return out, nil
}

func respond(w http.ResponseWriter, status int, v any, err error) {
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, status, v)
}
