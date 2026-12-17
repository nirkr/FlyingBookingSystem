package workflows

import (
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"go.temporal.io/sdk/converter"
	"go.temporal.io/sdk/testsuite"
	"go.temporal.io/sdk/workflow"

	"github.com/nirkr/FlyingBookingSystem/server/internal/booking"
)

var testFlight = booking.Flight{ID: "T1", Rows: 2, Columns: []string{"A", "B"}}

// step sends one update at a point in workflow time and checks the error type it gets back.
type step struct {
	at       time.Duration
	update   string
	arg      any
	wantType string
}

func hold(order string, until time.Duration, seats ...booking.SeatID) booking.ReplaceHoldRequest {
	return booking.ReplaceHoldRequest{FlightID: testFlight.ID, OrderID: order, Seats: seats, HoldUntil: testStart.Add(until)}
}

// pinned is the request OrderWorkflow sends when payment starts: same seats, no deadline.
func pinned(order string, seats ...booking.SeatID) booking.ReplaceHoldRequest {
	return booking.ReplaceHoldRequest{FlightID: testFlight.ID, OrderID: order, Seats: seats}
}

func forOrder(order string) booking.FlightOrderRequest {
	return booking.FlightOrderRequest{FlightID: testFlight.ID, OrderID: order}
}

var testStart = time.Date(2027, 1, 1, 12, 0, 0, 0, time.UTC)

func TestFlightWorkflow(t *testing.T) {
	tests := []struct {
		name  string
		steps []step
		check time.Duration
		want  map[booking.SeatID]booking.SeatStatus
	}{
		{"second claim on a seat loses", []step{
			{time.Second, booking.UpdateReplaceHold, hold("alice", time.Hour, "1A"), ""},
			{time.Second, booking.UpdateReplaceHold, hold("bob", time.Hour, "1A", "1B"), booking.ErrTypeSeatsTaken},
		}, 2 * time.Second, map[booking.SeatID]booking.SeatStatus{"1A": booking.SeatHeld, "1B": booking.SeatAvailable}},

		{"failed replace keeps the old hold", []step{
			{time.Second, booking.UpdateReplaceHold, hold("alice", time.Hour, "1A"), ""},
			{time.Second, booking.UpdateReplaceHold, hold("bob", time.Hour, "2A"), ""},
			{2 * time.Second, booking.UpdateReplaceHold, hold("alice", time.Hour, "1B", "2A"), booking.ErrTypeSeatsTaken},
		}, 3 * time.Second, map[booking.SeatID]booking.SeatStatus{"1A": booking.SeatHeld, "1B": booking.SeatAvailable, "2A": booking.SeatHeld}},

		{"replace moves the hold and repeats are harmless", []step{
			{time.Second, booking.UpdateReplaceHold, hold("alice", time.Hour, "1A"), ""},
			{2 * time.Second, booking.UpdateReplaceHold, hold("alice", time.Hour, "1B"), ""},
			{2 * time.Second, booking.UpdateReplaceHold, hold("alice", time.Hour, "1B"), ""},
		}, 3 * time.Second, map[booking.SeatID]booking.SeatStatus{"1A": booking.SeatAvailable, "1B": booking.SeatHeld}},

		{"confirm books and repeats, release then leaves booked seats", []step{
			{time.Second, booking.UpdateReplaceHold, hold("alice", time.Hour, "1A"), ""},
			{2 * time.Second, booking.UpdateConfirmSeats, forOrder("alice"), ""},
			{2500 * time.Millisecond, booking.UpdateConfirmSeats, forOrder("alice"), ""},
			{3 * time.Second, booking.UpdateReleaseSeats, forOrder("alice"), ""},
			{3 * time.Second, booking.UpdateConfirmSeats, forOrder("bob"), booking.ErrTypeHoldExpired},
		}, 4 * time.Second, map[booking.SeatID]booking.SeatStatus{"1A": booking.SeatBooked}},

		{"sweep frees an abandoned hold", []step{
			{time.Second, booking.UpdateReplaceHold, hold("alice", 5*time.Minute, "1A"), ""},
		}, 6 * time.Minute, map[booking.SeatID]booking.SeatStatus{"1A": booking.SeatAvailable}},

		{"an expired hold can be claimed by another order", []step{
			{time.Second, booking.UpdateReplaceHold, hold("alice", 5*time.Minute, "1A"), ""},
			{10 * time.Minute, booking.UpdateReplaceHold, hold("bob", time.Hour, "1A"), ""},
		}, 11 * time.Minute, map[booking.SeatID]booking.SeatStatus{"1A": booking.SeatHeld}},

		{"a pinned hold outlives every sweep and still books", []step{
			{time.Second, booking.UpdateReplaceHold, hold("alice", 5*time.Minute, "1A"), ""},
			{2 * time.Second, booking.UpdateReplaceHold, pinned("alice", "1A"), ""},
			{49 * time.Hour, booking.UpdateReplaceHold, hold("bob", time.Hour, "1A"), booking.ErrTypeSeatsTaken},
			{50 * time.Hour, booking.UpdateConfirmSeats, forOrder("alice"), ""},
		}, 51 * time.Hour, map[booking.SeatID]booking.SeatStatus{"1A": booking.SeatBooked}},

		{"release after a failed payment frees a pinned hold", []step{
			{time.Second, booking.UpdateReplaceHold, pinned("alice", "1A", "1B"), ""},
			{2 * time.Second, booking.UpdateReleaseSeats, forOrder("alice"), ""},
		}, 3 * time.Second, map[booking.SeatID]booking.SeatStatus{"1A": booking.SeatAvailable, "1B": booking.SeatAvailable}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			env := newFlightEnv()
			results := make([]*updateResult, len(tt.steps))
			for i, s := range tt.steps {
				env.RegisterDelayedCallback(func() { results[i] = sendUpdate(env, s.update, s.arg) }, s.at)
			}
			env.RegisterDelayedCallback(func() {
				for i, s := range tt.steps {
					require.Equal(t, s.wantType, errType(results[i].err), "step %d: %s %+v", i, s.update, s.arg)
				}
				state := querySeatMap(t, env)
				for id, status := range tt.want {
					require.Equal(t, status, state.Seats[id].Status, id)
				}
				env.CancelWorkflow()
			}, tt.check)
			env.ExecuteWorkflow(FlightWorkflow, newFlightState())
			require.True(t, env.IsWorkflowCompleted())
		})
	}
}

func TestFlightWorkflowContinuesAsNewWithState(t *testing.T) {
	env := newFlightEnv()
	env.RegisterDelayedCallback(func() {
		sendUpdate(env, booking.UpdateReplaceHold, hold("alice", time.Hour, "1A"))
	}, time.Second)
	env.RegisterDelayedCallback(func() {
		env.SetContinueAsNewSuggested(true)
		sendUpdate(env, booking.UpdateReleaseSeats, forOrder("nobody"))
	}, 2*time.Second)
	env.ExecuteWorkflow(FlightWorkflow, newFlightState())

	var canErr *workflow.ContinueAsNewError
	require.True(t, errors.As(env.GetWorkflowError(), &canErr))
	var carried booking.FlightState
	require.NoError(t, workflowArg(canErr, &carried))
	require.Equal(t, booking.SeatHeld, carried.Seats["1A"].Status)
}

func newFlightEnv() *testsuite.TestWorkflowEnvironment {
	env := (&testsuite.WorkflowTestSuite{}).NewTestWorkflowEnvironment()
	env.SetStartTime(testStart)
	return env
}

func newFlightState() booking.FlightState {
	return booking.FlightState{FlightID: testFlight.ID, Seats: booking.NewSeatMap(testFlight)}
}

func querySeatMap(t *testing.T, env *testsuite.TestWorkflowEnvironment) booking.FlightState {
	val, err := env.QueryWorkflow(booking.QuerySeatMap)
	require.NoError(t, err)
	var state booking.FlightState
	require.NoError(t, val.Get(&state))
	return state
}

// updateResult is filled in when the update is rejected or completes.
type updateResult struct {
	done bool
	err  error
}

// sendUpdate starts an update in the test env, with no argument when arg is nil; read the result in a later callback.
func sendUpdate(env *testsuite.TestWorkflowEnvironment, name string, arg any) *updateResult {
	var args []any
	if arg != nil {
		args = []any{arg}
	}
	res := &updateResult{}
	finish := func(err error) { res.done, res.err = true, err }
	env.UpdateWorkflow(name, uuid.NewString(), &testsuite.TestUpdateCallback{
		OnAccept:   func() {},
		OnReject:   finish,
		OnComplete: func(_ any, err error) { finish(err) },
	}, args...)
	return res
}

func errType(err error) string {
	t, _ := booking.ErrorType(err)
	return t
}

func workflowArg(canErr *workflow.ContinueAsNewError, out any) error {
	return converter.GetDefaultDataConverter().FromPayloads(canErr.Input, out)
}
