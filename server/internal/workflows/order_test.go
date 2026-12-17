package workflows

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
	enumspb "go.temporal.io/api/enums/v1"
	"go.temporal.io/sdk/temporal"
	"go.temporal.io/sdk/testsuite"

	"github.com/nirkr/FlyingBookingSystem/server/internal/activities"
	"github.com/nirkr/FlyingBookingSystem/server/internal/booking"
)

const (
	testHold = 15 * time.Minute
	testFare = 300
	// pinHold keys a failure for the ReplaceHold call that pins the hold at payment start.
	pinHold = "FlightReplaceHold/pin"
)

// probe queries the order status at a point in workflow time.
type probe struct {
	at   time.Duration
	want booking.OrderStatus
}

func seats(ids ...booking.SeatID) step {
	return step{update: booking.UpdateOrderSeats, arg: ids}
}

func pay(code string) step {
	return step{update: booking.UpdatePay, arg: code}
}

func cancel() step {
	return step{update: booking.UpdateCancel}
}

func (s step) after(at time.Duration) step { s.at = at; return s }

func (s step) rejectedWith(errType string) step { s.wantType = errType; return s }

func TestOrderWorkflow(t *testing.T) {
	declined := errors.New("declined")
	tests := []struct {
		name       string
		failing    map[string]error
		slow       map[string]time.Duration
		steps      []step
		probes     []probe
		wantStatus booking.OrderStatus
		wantTotal  int
		wantEnd    time.Duration
		wantCalls  map[string]int
	}{
		{name: "happy path confirms",
			steps:      []step{seats("1A", "1B").after(time.Second), pay("12345").after(2 * time.Second)},
			probes:     []probe{{1500 * time.Millisecond, booking.OrderSeatsHeld}},
			wantStatus: booking.OrderConfirmed,
			wantTotal:  2 * testFare,
			wantCalls:  map[string]int{"FlightReplaceHold": 2, "ValidatePaymentCode": 1, "ChargeUser": 1, "FlightConfirmSeats": 1, "SendConfirmation": 1, "FlightReleaseSeats": 0}},

		{name: "total follows the held seats",
			steps:      []step{seats("1A", "1B", "2A").after(time.Second), seats("2B").after(2 * time.Second)},
			wantStatus: booking.OrderExpired,
			wantTotal:  testFare},

		{name: "untouched hold expires and releases seats",
			steps:      []step{seats("1A").after(time.Second)},
			wantStatus: booking.OrderExpired,
			wantEnd:    time.Second + testHold,
			wantCalls:  map[string]int{"FlightReleaseSeats": 1, "ValidatePaymentCode": 0}},

		{name: "seat change restarts the 15 minute timer",
			steps:      []step{seats("1A").after(time.Second), seats("1B").after(10 * time.Minute)},
			probes:     []probe{{20 * time.Minute, booking.OrderSeatsHeld}},
			wantStatus: booking.OrderExpired,
			wantEnd:    10*time.Minute + testHold},

		{name: "three declines fail the order and release seats",
			failing:    map[string]error{"ValidatePaymentCode": declined},
			steps:      []step{seats("1A").after(time.Second), pay("12345").after(2 * time.Second)},
			wantStatus: booking.OrderPaymentFailed,
			wantCalls:  map[string]int{"ValidatePaymentCode": paymentAttempts, "ChargeUser": 0, "FlightReleaseSeats": 1}},

		{name: "taken seats are reported and nothing is held",
			failing:    map[string]error{"FlightReplaceHold": booking.NewSeatsTakenError([]booking.SeatID{"1A"})},
			steps:      []step{seats("1A").after(time.Second).rejectedWith(booking.ErrTypeSeatsTaken)},
			probes:     []probe{{2 * time.Second, booking.OrderCreated}},
			wantStatus: booking.OrderExpired,
			wantEnd:    testHold},

		{name: "bad payment input is rejected without an attempt",
			steps: []step{
				pay("12345").after(time.Second).rejectedWith(booking.ErrTypeInvalidState),
				seats().after(2 * time.Second).rejectedWith(booking.ErrTypeInvalidRequest),
				seats("1A").after(3 * time.Second),
				pay("12a45").after(4 * time.Second).rejectedWith(booking.ErrTypeInvalidCode),
				pay("12345").after(5 * time.Second),
			},
			wantStatus: booking.OrderConfirmed,
			wantCalls:  map[string]int{"ValidatePaymentCode": 1}},

		{name: "hold lost before payment charges nothing",
			failing:    map[string]error{pinHold: booking.NewSeatsTakenError([]booking.SeatID{"1A"})},
			steps:      []step{seats("1A").after(time.Second), pay("12345").after(2 * time.Second)},
			wantStatus: booking.OrderExpired,
			wantCalls:  map[string]int{"ValidatePaymentCode": 0, "ChargeUser": 0, "FlightReleaseSeats": 1}},

		{name: "paid order that can't book its seats is flagged, not silently refunded",
			failing:    map[string]error{"FlightConfirmSeats": booking.NewError(booking.ErrTypeHoldExpired, "gone")},
			steps:      []step{seats("1A").after(time.Second), pay("12345").after(2 * time.Second)},
			wantStatus: booking.OrderPaymentFailed,
			wantCalls:  map[string]int{"ChargeUser": 1, "SendConfirmation": 0, "FlightReleaseSeats": 1}},

		{name: "hold timer is frozen while paying",
			slow:       map[string]time.Duration{"ValidatePaymentCode": 2 * time.Second},
			steps:      []step{seats("1A").after(time.Second), pay("12345").after(testHold)},
			probes:     []probe{{time.Second + testHold, booking.OrderPaying}},
			wantStatus: booking.OrderConfirmed,
			wantEnd:    testHold + 2*time.Second},

		{name: "second pay and seat changes are rejected while paying",
			slow: map[string]time.Duration{"ValidatePaymentCode": 2 * time.Second},
			steps: []step{
				seats("1A").after(time.Second),
				pay("12345").after(2 * time.Second),
				pay("12345").after(3 * time.Second).rejectedWith(booking.ErrTypeInvalidState),
				seats("1B").after(3 * time.Second).rejectedWith(booking.ErrTypeInvalidState),
			},
			wantStatus: booking.OrderConfirmed,
			wantCalls:  map[string]int{"ValidatePaymentCode": 1, "ChargeUser": 1}},

		{name: "gateway timeouts count as attempts and fail the order",
			failing:    map[string]error{"ValidatePaymentCode": temporal.NewTimeoutError(enumspb.TIMEOUT_TYPE_START_TO_CLOSE, nil)},
			steps:      []step{seats("1A").after(time.Second), pay("12345").after(2 * time.Second)},
			wantStatus: booking.OrderPaymentFailed,
			wantCalls:  map[string]int{"ValidatePaymentCode": paymentAttempts, "ChargeUser": 0, "FlightReleaseSeats": 1}},

		{name: "cancel while holding seats releases them; a second cancel is rejected",
			steps:      []step{seats("1A").after(time.Second), cancel().after(2 * time.Second), cancel().after(2 * time.Second).rejectedWith(booking.ErrTypeInvalidState)},
			wantStatus: booking.OrderCancelled,
			wantTotal:  testFare,
			wantEnd:    2 * time.Second,
			wantCalls:  map[string]int{"FlightReleaseSeats": 1, "ValidatePaymentCode": 0}},

		{name: "cancel before picking seats ends the order and blocks seat changes",
			steps:      []step{cancel().after(time.Second), seats("1A").after(time.Second).rejectedWith(booking.ErrTypeInvalidState)},
			wantStatus: booking.OrderCancelled,
			wantEnd:    time.Second},

		{name: "cancel is rejected while paying",
			slow:       map[string]time.Duration{"ValidatePaymentCode": 2 * time.Second},
			steps:      []step{seats("1A").after(time.Second), pay("12345").after(2 * time.Second), cancel().after(3 * time.Second).rejectedWith(booking.ErrTypeInvalidState)},
			wantStatus: booking.OrderConfirmed,
			wantCalls:  map[string]int{"FlightReleaseSeats": 0}},

		{name: "cancel is rejected after the hold expired",
			steps:      []step{seats("1A").after(time.Second), cancel().after(time.Second + testHold).rejectedWith(booking.ErrTypeInvalidState)},
			wantStatus: booking.OrderExpired,
			wantCalls:  map[string]int{"FlightReleaseSeats": 1}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			env := newOrderEnv(tt.failing, tt.slow)
			results := make([]*updateResult, len(tt.steps))
			for i, s := range tt.steps {
				env.RegisterDelayedCallback(func() { results[i] = sendUpdate(env, s.update, s.arg) }, s.at)
			}
			for _, p := range tt.probes {
				env.RegisterDelayedCallback(func() { require.Equal(t, p.want, queryOrder(t, env).Status, "at %s", p.at) }, p.at)
			}
			env.ExecuteWorkflow(OrderWorkflow, booking.OrderInput{OrderID: "o1", FlightID: testFlight.ID, Fare: testFare, HoldDuration: testHold})

			require.NoError(t, env.GetWorkflowError())
			for i, s := range tt.steps {
				require.True(t, results[i].done, "step %d never finished", i)
				require.Equal(t, s.wantType, errType(results[i].err), "step %d: %s %v", i, s.update, s.arg)
			}
			var final booking.OrderState
			require.NoError(t, env.GetWorkflowResult(&final))
			require.Equal(t, tt.wantStatus, final.Status, final.FailureReason)
			if tt.wantTotal > 0 {
				require.Equal(t, tt.wantTotal, final.Total)
			}
			if tt.wantEnd > 0 {
				require.WithinDuration(t, testStart.Add(tt.wantEnd), env.Now(), 0)
			}
			for name, n := range tt.wantCalls {
				env.AssertActivityNumberOfCalls(t, name, n)
			}
		})
	}
}

func TestOrderStatusQueryTracksVersion(t *testing.T) {
	env := newOrderEnv(nil, nil)
	env.RegisterDelayedCallback(func() { sendUpdate(env, booking.UpdateOrderSeats, []booking.SeatID{"1A"}) }, time.Second)
	env.RegisterDelayedCallback(func() {
		state := queryOrder(t, env)
		require.Equal(t, int64(1), state.Version)
		require.Equal(t, []booking.SeatID{"1A"}, state.Seats)
		require.WithinDuration(t, testStart.Add(time.Second+testHold), state.ExpiresAt, 0)
	}, 2*time.Second)
	env.ExecuteWorkflow(OrderWorkflow, booking.OrderInput{OrderID: "o1", FlightID: testFlight.ID, Fare: testFare, HoldDuration: testHold})
	require.NoError(t, env.GetWorkflowError())
}

// newOrderEnv mocks every activity as succeeding, except those listed in failing; slow ones take that long.
func newOrderEnv(failing map[string]error, slow map[string]time.Duration) *testsuite.TestWorkflowEnvironment {
	env := newFlightEnv()
	env.RegisterActivity(&activities.Activities{})
	env.OnActivity("FlightReplaceHold", mock.Anything, mock.Anything).Return(func(_ context.Context, req booking.ReplaceHoldRequest) error {
		if req.HoldUntil.IsZero() {
			return failing[pinHold]
		}
		return failing["FlightReplaceHold"]
	})
	for _, name := range []string{"FlightConfirmSeats", "FlightReleaseSeats", "ValidatePaymentCode", "SendConfirmation"} {
		env.OnActivity(name, mock.Anything, mock.Anything).Return(failing[name]).After(slow[name])
	}
	env.OnActivity("ChargeUser", mock.Anything, mock.Anything).Return("FB-TEST", nil)
	return env
}

func queryOrder(t *testing.T, env *testsuite.TestWorkflowEnvironment) booking.OrderState {
	val, err := env.QueryWorkflow(booking.QueryOrderStatus)
	require.NoError(t, err)
	var state booking.OrderState
	require.NoError(t, val.Get(&state))
	return state
}
