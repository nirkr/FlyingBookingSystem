package activities

import (
	"errors"
	"testing"

	"github.com/stretchr/testify/require"
	"go.temporal.io/sdk/temporal"
	"go.temporal.io/sdk/testsuite"

	"github.com/nirkr/FlyingBookingSystem/internal/booking"
)

func TestValidatePaymentCode(t *testing.T) {
	tests := []struct {
		name    string
		code    string
		roll    float64
		wantErr bool
	}{
		{"approved above the failure rate", "12345", 0.15, false},
		{"declined below the failure rate", "12345", 0.14, true},
		{"sandbox code always declines", CodeAlwaysDeclined, 0.99, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			env := (&testsuite.WorkflowTestSuite{}).NewTestActivityEnvironment()
			env.RegisterActivity(&Activities{FailureRate: 0.15, Roll: func() float64 { return tt.roll }})
			_, err := env.ExecuteActivity((&Activities{}).ValidatePaymentCode, booking.PaymentRequest{OrderID: "o1", Code: tt.code})
			require.Equal(t, tt.wantErr, err != nil, err)
		})
	}
}

func TestChargeUserIsIdempotent(t *testing.T) {
	env := (&testsuite.WorkflowTestSuite{}).NewTestActivityEnvironment()
	env.RegisterActivity(&Activities{})
	codes := make([]string, 2)
	for i := range codes {
		val, err := env.ExecuteActivity((&Activities{}).ChargeUser, "order-1")
		require.NoError(t, err)
		require.NoError(t, val.Get(&codes[i]))
	}
	require.Equal(t, codes[0], codes[1])
	require.Regexp(t, `^FB-[0-9A-F]{8}$`, codes[0])
}

func TestBusinessError(t *testing.T) {
	tests := []struct {
		name          string
		in            error
		wantType      string
		wantRetryable bool
	}{
		{"seats taken keeps the seat list", booking.NewSeatsTakenError([]booking.SeatID{"1A"}), booking.ErrTypeSeatsTaken, false},
		{"other flight answers stay typed", booking.NewError(booking.ErrTypeHoldExpired, "gone"), booking.ErrTypeHoldExpired, false},
		{"transport errors are retried", errors.New("connection refused"), "", true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := businessError(tt.in)
			errType, _ := booking.ErrorType(err)
			require.Equal(t, tt.wantType, errType)
			var appErr *temporal.ApplicationError
			require.Equal(t, tt.wantRetryable, !errors.As(err, &appErr) || !appErr.NonRetryable())
		})
	}
	taken, ok := booking.TakenSeats(businessError(booking.NewSeatsTakenError([]booking.SeatID{"1A"})))
	require.True(t, ok)
	require.Equal(t, []booking.SeatID{"1A"}, taken)
	require.NoError(t, businessError(nil))
}
