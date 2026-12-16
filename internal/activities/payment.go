package activities

import (
	"context"
	"crypto/sha256"
	"fmt"
	"strings"
	"time"

	"go.temporal.io/sdk/activity"

	"github.com/nirkr/FlyingBookingSystem/internal/booking"
)

// Sandbox codes force an outcome, like a payment provider's test cards.
const (
	CodeAlwaysDeclined = "00000"
	CodeGatewayHangs   = "99999"
)

// ValidatePaymentCode simulates the gateway: some latency, then a random decline at FailureRate.
func (a *Activities) ValidatePaymentCode(ctx context.Context, req booking.PaymentRequest) error {
	if req.Code == CodeGatewayHangs {
		<-ctx.Done() // the attempt's 3 s timeout ends it
		return ctx.Err()
	}
	if err := sleep(ctx, a.PaymentLatency); err != nil {
		return err
	}
	attempt := activity.GetInfo(ctx).Attempt
	if req.Code == CodeAlwaysDeclined || a.roll() < a.FailureRate {
		activity.GetLogger(ctx).Warn("payment declined", "order", req.OrderID, "attempt", attempt)
		return fmt.Errorf("payment gateway declined the code (attempt %d)", attempt)
	}
	return nil
}

// ChargeUser charges once per order: the confirmation code is derived from the order ID, so retries return the same charge.
func (a *Activities) ChargeUser(ctx context.Context, orderID string) (string, error) {
	code := confirmationCode(orderID)
	activity.GetLogger(ctx).Info("charged", "order", orderID, "confirmation", code)
	return code, nil
}

func (a *Activities) SendConfirmation(ctx context.Context, order booking.OrderState) error {
	activity.GetLogger(ctx).Info("confirmation sent", "order", order.OrderID, "seats", order.Seats, "confirmation", order.ConfirmationCode)
	return nil
}

func confirmationCode(orderID string) string {
	sum := sha256.Sum256([]byte(orderID))
	return "FB-" + strings.ToUpper(fmt.Sprintf("%x", sum[:4]))
}

func sleep(ctx context.Context, d time.Duration) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(d):
		return nil
	}
}
