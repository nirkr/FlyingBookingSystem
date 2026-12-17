package api

import (
	"testing"
	"time"

	enumspb "go.temporal.io/api/enums/v1"
	failurepb "go.temporal.io/api/failure/v1"
)

func TestFailureText(t *testing.T) {
	timeout := &failurepb.Failure{Message: "activity StartToClose timeout", FailureInfo: &failurepb.Failure_TimeoutFailureInfo{
		TimeoutFailureInfo: &failurepb.TimeoutFailureInfo{TimeoutType: enumspb.TIMEOUT_TYPE_START_TO_CLOSE}}}
	tests := []struct {
		name string
		in   *failurepb.Failure
		want string
	}{
		{"decline drops the attempt suffix", &failurepb.Failure{Message: "payment gateway declined the code (attempt 2)"}, "payment gateway declined the code"},
		{"timeout names its kind", timeout, "timed out (StartToClose)"},
		{"wrapped timeout is found", &failurepb.Failure{Message: "giving up", Cause: timeout}, "timed out (StartToClose)"},
		{"nil", nil, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := failureText(tt.in); got != tt.want {
				t.Errorf("got %q, want %q", got, tt.want)
			}
		})
	}
}

func TestAttemptEntriesPlaceTimedOutAttemptBeforeRetry(t *testing.T) {
	started := time.Date(2027, 1, 1, 10, 0, 4, 0, time.UTC)
	got := attemptEntries("ValidatePaymentCode", 2, started, &failurepb.Failure{Message: "x"}, time.Time{})
	if len(got) != 2 || !got[0].At.Before(started) || got[1].Text != "ValidatePaymentCode attempt 2 running" {
		t.Fatalf("unexpected entries: %+v", got)
	}
}
