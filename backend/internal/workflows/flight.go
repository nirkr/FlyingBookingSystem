// Package workflows holds the Temporal workflows: one FlightWorkflow per flight, one OrderWorkflow per order.
package workflows

import (
	"time"

	"go.temporal.io/sdk/workflow"

	"github.com/nirkr/FlyingBookingSystem/backend/internal/booking"
)

// idleWake bounds how long the sweep loop sleeps when no seat is held.
const idleWake = 24 * time.Hour

// flight owns one flight's seat map; every update handler runs to completion without blocking.
type flight struct {
	state booking.FlightState
}

// FlightWorkflow is the long-lived owner of one flight's seat inventory.
func FlightWorkflow(ctx workflow.Context, state booking.FlightState) error {
	f := &flight{state: state}
	if err := f.register(ctx); err != nil {
		return err
	}
	for !workflow.GetInfo(ctx).GetContinueAsNewSuggested() {
		if err := f.sweepUntilChange(ctx); err != nil {
			return err
		}
	}
	if err := workflow.Await(ctx, func() bool { return workflow.AllHandlersFinished(ctx) }); err != nil {
		return err
	}
	return workflow.NewContinueAsNewError(ctx, FlightWorkflow, f.state)
}

func (f *flight) register(ctx workflow.Context) error {
	if err := workflow.SetQueryHandler(ctx, booking.QuerySeatMap, func() (booking.FlightState, error) {
		return f.state, nil
	}); err != nil {
		return err
	}
	if err := workflow.SetUpdateHandlerWithOptions(ctx, booking.UpdateReplaceHold,
		func(ctx workflow.Context, req booking.ReplaceHoldRequest) error {
			f.set(booking.ApplyHold(f.state.Seats, req.OrderID, req.Seats, req.HoldUntil))
			return nil
		},
		workflow.UpdateHandlerOptions{Validator: func(ctx workflow.Context, req booking.ReplaceHoldRequest) error {
			return booking.CheckHold(f.state.Seats, req.OrderID, req.Seats, workflow.Now(ctx))
		}},
	); err != nil {
		return err
	}
	if err := workflow.SetUpdateHandler(ctx, booking.UpdateConfirmSeats, func(ctx workflow.Context, req booking.FlightOrderRequest) error {
		seats, confirmed := booking.ConfirmOrder(f.state.Seats, req.OrderID)
		switch {
		case confirmed > 0:
			f.set(seats)
			return nil
		case booking.HasBooking(f.state.Seats, req.OrderID):
			return nil // a retry after ContinueAsNew, where UpdateID dedupe no longer applies
		}
		return booking.NewError(booking.ErrTypeHoldExpired, "order %s holds no seats", req.OrderID)
	}); err != nil {
		return err
	}
	return workflow.SetUpdateHandler(ctx, booking.UpdateReleaseSeats, func(ctx workflow.Context, req booking.FlightOrderRequest) error {
		f.set(booking.ReleaseOrder(f.state.Seats, req.OrderID))
		return nil
	})
}

// sweepUntilChange sleeps until the next hold deadline, a seat change or a ContinueAsNew hint, then frees expired holds.
func (f *flight) sweepUntilChange(ctx workflow.Context) error {
	wait := idleWake
	if next, ok := booking.NextExpiry(f.state.Seats); ok {
		wait = next.Sub(workflow.Now(ctx))
	}
	if wait > 0 {
		seen := f.state.Version
		changed := func() bool { return f.state.Version != seen || workflow.GetInfo(ctx).GetContinueAsNewSuggested() }
		if _, err := workflow.AwaitWithTimeout(ctx, wait, changed); err != nil {
			return err
		}
	}
	if now := workflow.Now(ctx); booking.HasExpired(f.state.Seats, now) {
		f.set(booking.ReleaseExpired(f.state.Seats, now))
	}
	return nil
}

// set swaps in a new seat map and bumps the version that queries and the sweep loop watch.
func (f *flight) set(seats booking.SeatMap) {
	f.state.Seats = seats
	f.state.Version++
}
