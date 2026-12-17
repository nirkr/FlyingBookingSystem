package workflows

import (
	"fmt"
	"regexp"
	"time"

	"go.temporal.io/sdk/temporal"
	"go.temporal.io/sdk/workflow"

	"github.com/nirkr/FlyingBookingSystem/server/internal/activities"
	"github.com/nirkr/FlyingBookingSystem/server/internal/booking"
)

const (
	// holdGrace keeps the flight's hold alive past the order deadline until payment pins it.
	holdGrace = 2 * time.Minute

	paymentBudget        = 10 * time.Second
	paymentAttemptLimit  = 3 * time.Second
	paymentAttempts      = 3
	paymentRetryInterval = 500 * time.Millisecond
)

var (
	act         *activities.Activities
	paymentCode = regexp.MustCompile(`^\d{5}$`)
)

// order holds OrderWorkflow's state; every change goes through change() so the version always moves.
type order struct {
	state       booking.OrderState
	hold        time.Duration
	code        string
	seatUpdates int
	cancelling  bool
}

// OrderWorkflow runs one order: seat hold with a refreshable timer, payment, then confirmation or release.
func OrderWorkflow(ctx workflow.Context, in booking.OrderInput) (booking.OrderState, error) {
	o := &order{
		hold: in.HoldDuration,
		state: booking.OrderState{
			OrderID:   in.OrderID,
			FlightID:  in.FlightID,
			Status:    booking.OrderCreated,
			Seats:     []booking.SeatID{},
			Fare:      in.Fare,
			ExpiresAt: workflow.Now(ctx).Add(in.HoldDuration),
		},
	}
	if err := o.register(ctx); err != nil {
		return o.state, err
	}
	paying, err := o.holdUntilPayOrExpiry(ctx)
	if err != nil {
		return o.state, err
	}
	switch {
	case o.cancelling:
		o.cancel(ctx)
	case paying:
		o.pay(ctx)
	default:
		o.fail(ctx, booking.OrderExpired, fmt.Sprintf("Your %s seat hold expired, so the seats were released.", o.hold))
	}
	err = workflow.Await(ctx, func() bool { return workflow.AllHandlersFinished(ctx) })
	return o.state, err
}

func (o *order) register(ctx workflow.Context) error {
	if err := workflow.SetQueryHandler(ctx, booking.QueryOrderStatus, func() (booking.OrderState, error) {
		return o.state, nil
	}); err != nil {
		return err
	}
	if err := workflow.SetUpdateHandlerWithOptions(ctx, booking.UpdateOrderSeats, o.updateSeats,
		workflow.UpdateHandlerOptions{Validator: o.validateSeatChange}); err != nil {
		return err
	}
	if err := workflow.SetUpdateHandlerWithOptions(ctx, booking.UpdatePay, o.startPayment,
		workflow.UpdateHandlerOptions{Validator: o.validatePay}); err != nil {
		return err
	}
	return workflow.SetUpdateHandlerWithOptions(ctx, booking.UpdateCancel, o.requestCancel,
		workflow.UpdateHandlerOptions{Validator: o.validateCancel})
}

// holdUntilPayOrExpiry waits out the hold, restarting it on every seat change; true means payment started, o.cancelling a cancel.
func (o *order) holdUntilPayOrExpiry(ctx workflow.Context) (bool, error) {
	for o.state.Status != booking.OrderPaying && !o.cancelling {
		if wait := o.state.ExpiresAt.Sub(workflow.Now(ctx)); wait > 0 {
			seen := o.state.Version
			if _, err := workflow.AwaitWithTimeout(ctx, wait, func() bool { return o.state.Version != seen || o.cancelling }); err != nil {
				return false, err
			}
			continue
		}
		if o.seatUpdates == 0 {
			return false, nil
		}
		// A seat change in flight may still restart the hold, so it decides whether we expire.
		if err := workflow.Await(ctx, func() bool { return o.seatUpdates == 0 }); err != nil {
			return false, err
		}
	}
	return o.state.Status == booking.OrderPaying, nil
}

func (o *order) validateSeatChange(ctx workflow.Context, seats []booking.SeatID) error {
	if err := o.validateOpen(ctx); err != nil {
		return err
	}
	if len(seats) == 0 {
		return booking.NewError(booking.ErrTypeInvalidRequest, "select at least one seat")
	}
	return nil
}

// updateSeats replaces the held seats on the flight and restarts the hold timer.
func (o *order) updateSeats(ctx workflow.Context, seats []booking.SeatID) (booking.OrderState, error) {
	o.seatUpdates++
	defer func() { o.seatUpdates-- }()

	expiresAt := workflow.Now(ctx).Add(o.hold)
	if err := workflow.ExecuteActivity(flightCtx(ctx), act.FlightReplaceHold, o.holdRequest(seats, expiresAt.Add(holdGrace))).Get(ctx, nil); err != nil {
		return o.state, businessOr(err)
	}
	o.change(func(s *booking.OrderState) {
		s.Seats, s.ExpiresAt, s.Status = seats, expiresAt, booking.OrderSeatsHeld
	})
	return o.state, nil
}

func (o *order) validatePay(ctx workflow.Context, code string) error {
	if !paymentCode.MatchString(code) {
		return booking.NewError(booking.ErrTypeInvalidCode, "payment code must be exactly 5 digits")
	}
	if err := o.validateOpen(ctx); err != nil {
		return err
	}
	if o.state.Status != booking.OrderSeatsHeld {
		return booking.NewError(booking.ErrTypeInvalidState, "select seats before paying")
	}
	return nil
}

// startPayment freezes the hold timer and hands the code to the main loop.
func (o *order) startPayment(ctx workflow.Context, code string) (booking.OrderState, error) {
	o.code = code
	o.change(func(s *booking.OrderState) { s.Status, s.ExpiresAt = booking.OrderPaying, time.Time{} })
	return o.state, nil
}

// validateCancel allows a cancel only before payment starts.
func (o *order) validateCancel(ctx workflow.Context) error {
	switch {
	case o.state.Status != booking.OrderCreated && o.state.Status != booking.OrderSeatsHeld:
		return booking.NewError(booking.ErrTypeInvalidState, "order is %s", o.state.Status)
	case o.cancelling:
		return booking.NewError(booking.ErrTypeInvalidState, "order is already being cancelled")
	case o.seatUpdates > 0:
		return booking.NewError(booking.ErrTypeInvalidState, "a seat change is still in progress")
	}
	return nil
}

// requestCancel hands the cancel to the main loop and returns once the seats are released.
func (o *order) requestCancel(ctx workflow.Context) (booking.OrderState, error) {
	o.cancelling = true
	err := workflow.Await(ctx, func() bool { return o.state.Status == booking.OrderCancelled })
	return o.state, err
}

// validateOpen rejects changes once the order left the seat-selection stage or its hold ran out.
func (o *order) validateOpen(ctx workflow.Context) error {
	switch {
	case o.state.Status == booking.OrderExpired:
		return booking.NewError(booking.ErrTypeHoldExpired, "seat hold expired")
	case o.state.Status != booking.OrderCreated && o.state.Status != booking.OrderSeatsHeld:
		return booking.NewError(booking.ErrTypeInvalidState, "order is %s", o.state.Status)
	case !workflow.Now(ctx).Before(o.state.ExpiresAt):
		return booking.NewError(booking.ErrTypeHoldExpired, "seat hold expired")
	case o.seatUpdates > 0:
		return booking.NewError(booking.ErrTypeInvalidState, "a seat change is still in progress")
	case o.cancelling:
		return booking.NewError(booking.ErrTypeInvalidState, "order is being cancelled")
	}
	return nil
}

// pay pins the hold, validates the code within its budget, charges, then books the seats.
func (o *order) pay(ctx workflow.Context) {
	if err := o.pinHold(ctx); err != nil {
		o.fail(ctx, booking.OrderExpired, "Your seat hold ran out before payment started, so nothing was charged.")
		return
	}
	payment := booking.PaymentRequest{OrderID: o.state.OrderID, Code: o.code}
	if err := workflow.ExecuteActivity(paymentCtx(ctx), act.ValidatePaymentCode, payment).Get(ctx, nil); err != nil {
		o.fail(ctx, booking.OrderPaymentFailed, fmt.Sprintf("Payment failed after %d attempts, so the seats were released.", paymentAttempts))
		return
	}
	var confirmation string
	if err := workflow.ExecuteActivity(flightCtx(ctx), act.ChargeUser, o.state.OrderID).Get(ctx, &confirmation); err != nil {
		o.fail(ctx, booking.OrderPaymentFailed, "We couldn't charge you, so the seats were released.")
		return
	}
	if err := workflow.ExecuteActivity(flightCtx(ctx), act.FlightConfirmSeats, o.flightOrder()).Get(ctx, nil); err != nil {
		// Only an operator can remove a pinned hold, so this needs a person, not an automatic refund.
		workflow.GetLogger(ctx).Error("paid order lost its pinned seats; refund by hand", "error", err)
		o.fail(ctx, booking.OrderPaymentFailed, "Your seats couldn't be booked; support will refund the charge.")
		return
	}
	o.change(func(s *booking.OrderState) { s.Status, s.ConfirmationCode = booking.OrderConfirmed, confirmation })
	if err := workflow.ExecuteActivity(flightCtx(ctx), act.SendConfirmation, o.state).Get(ctx, nil); err != nil {
		workflow.GetLogger(ctx).Error("confirmation not sent; order stays confirmed", "error", err)
	}
}

// pinHold removes the hold's deadline so the seats can't be lost while payment runs.
func (o *order) pinHold(ctx workflow.Context) error {
	return workflow.ExecuteActivity(flightCtx(ctx), act.FlightReplaceHold, o.holdRequest(o.state.Seats, time.Time{})).Get(ctx, nil)
}

// fail ends the order and releases its seats; FlightWorkflow's own sweep is the backstop if the release fails.
func (o *order) fail(ctx workflow.Context, status booking.OrderStatus, reason string) {
	o.change(func(s *booking.OrderState) { s.Status, s.FailureReason, s.ExpiresAt = status, reason, time.Time{} })
	if err := workflow.ExecuteActivity(flightCtx(ctx), act.FlightReleaseSeats, o.flightOrder()).Get(ctx, nil); err != nil {
		workflow.GetLogger(ctx).Error("seat release failed; flight sweep will free them", "error", err)
	}
}

// cancel releases the seats first, so CANCELLED means they are already free.
func (o *order) cancel(ctx workflow.Context) {
	if err := workflow.ExecuteActivity(flightCtx(ctx), act.FlightReleaseSeats, o.flightOrder()).Get(ctx, nil); err != nil {
		workflow.GetLogger(ctx).Error("seat release failed; flight sweep will free them", "error", err)
	}
	o.change(func(s *booking.OrderState) {
		s.Status, s.ExpiresAt = booking.OrderCancelled, time.Time{}
		s.FailureReason = "You cancelled this order; your seats were released."
	})
}

// change applies a mutation, reprices the order and bumps the version.
func (o *order) change(apply func(*booking.OrderState)) {
	apply(&o.state)
	o.state.Total = o.state.Fare * len(o.state.Seats)
	o.state.Version++
}

// holdRequest asks the flight to hold seats for this order until holdUntil; zero pins the hold.
func (o *order) holdRequest(seats []booking.SeatID, holdUntil time.Time) booking.ReplaceHoldRequest {
	return booking.ReplaceHoldRequest{FlightID: o.state.FlightID, OrderID: o.state.OrderID, Seats: seats, HoldUntil: holdUntil}
}

func (o *order) flightOrder() booking.FlightOrderRequest {
	return booking.FlightOrderRequest{FlightID: o.state.FlightID, OrderID: o.state.OrderID}
}

// flightCtx retries until the call lands: giving up could leave the flight applying an update the order thinks failed.
func flightCtx(ctx workflow.Context) workflow.Context {
	return workflow.WithActivityOptions(ctx, workflow.ActivityOptions{
		StartToCloseTimeout: 10 * time.Second,
		RetryPolicy:         &temporal.RetryPolicy{InitialInterval: time.Second, MaximumInterval: 30 * time.Second},
	})
}

// paymentCtx gives code validation 3 attempts inside a 10s total budget.
func paymentCtx(ctx workflow.Context) workflow.Context {
	return workflow.WithActivityOptions(ctx, workflow.ActivityOptions{
		ScheduleToCloseTimeout: paymentBudget,
		StartToCloseTimeout:    paymentAttemptLimit,
		RetryPolicy: &temporal.RetryPolicy{
			InitialInterval:    paymentRetryInterval,
			BackoffCoefficient: 1.0,
			MaximumAttempts:    paymentAttempts,
		},
	})
}

// businessOr returns the typed booking error inside err, or err itself.
func businessOr(err error) error {
	if bizErr, ok := booking.AsBusinessError(err); ok {
		return bizErr
	}
	return err
}
