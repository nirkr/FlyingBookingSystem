package activities

import (
	"context"
	"errors"
	"fmt"

	"go.temporal.io/sdk/activity"
	"go.temporal.io/sdk/client"
	"go.temporal.io/sdk/temporal"

	"github.com/nirkr/FlyingBookingSystem/internal/booking"
)

func (a *Activities) FlightReplaceHold(ctx context.Context, req booking.ReplaceHoldRequest) error {
	return a.updateFlight(ctx, req.FlightID, booking.UpdateReplaceHold, req)
}

func (a *Activities) FlightConfirmSeats(ctx context.Context, req booking.FlightOrderRequest) error {
	return a.updateFlight(ctx, req.FlightID, booking.UpdateConfirmSeats, req)
}

func (a *Activities) FlightReleaseSeats(ctx context.Context, req booking.FlightOrderRequest) error {
	return a.updateFlight(ctx, req.FlightID, booking.UpdateReleaseSeats, req)
}

// updateFlight sends an Update to FlightWorkflow; the UpdateID is stable across retries so Temporal dedupes them.
func (a *Activities) updateFlight(ctx context.Context, flightID, name string, arg any) error {
	info := activity.GetInfo(ctx)
	handle, err := a.Client.UpdateWorkflow(ctx, client.UpdateWorkflowOptions{
		UpdateID:     info.WorkflowExecution.ID + "/" + info.ActivityID,
		WorkflowID:   booking.FlightWorkflowID(flightID),
		UpdateName:   name,
		Args:         []any{arg},
		WaitForStage: client.WorkflowUpdateStageCompleted,
	})
	if err == nil {
		err = handle.Get(ctx, nil)
	}
	return businessError(err)
}

// businessError makes the flight's answers (seats taken, no hold) non-retryable; anything else is retried.
func businessError(err error) error {
	if err == nil {
		return nil
	}
	if taken, ok := booking.TakenSeats(err); ok {
		return booking.NewSeatsTakenError(taken)
	}
	var appErr *temporal.ApplicationError
	if errors.As(err, &appErr) {
		return booking.NewError(appErr.Type(), "%s", appErr.Message())
	}
	return fmt.Errorf("update flight: %w", err)
}
