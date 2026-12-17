package api

import (
	"context"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	enumspb "go.temporal.io/api/enums/v1"
	failurepb "go.temporal.io/api/failure/v1"
	historypb "go.temporal.io/api/history/v1"

	"github.com/nirkr/FlyingBookingSystem/server/internal/booking"
)

// TraceEntry is one line of an order's behind-the-scenes log.
type TraceEntry struct {
	At   time.Time `json:"at"`
	Kind string    `json:"kind"` // info | ok | fail | wait
	Text string    `json:"text"`
}

// Trace is the order's workflow history in plain words, plus retry attempts seen live.
type Trace struct {
	WorkflowID string       `json:"workflowId"`
	Entries    []TraceEntry `json:"entries"`
	Final      bool         `json:"final"`
}

// streamTrace streams an order's trace; retries live only in describe, so each stream remembers the attempts it saw.
func (s *Server) streamTrace(w http.ResponseWriter, r *http.Request) {
	wid := booking.OrderWorkflowID(r.PathValue("id"))
	var seen []TraceEntry
	streamSSE(w, r, func(ctx context.Context) (snapshot[Trace], error) {
		desc, err := s.temporal.DescribeWorkflowExecution(ctx, wid, "")
		if err != nil {
			return snapshot[Trace]{}, err
		}
		for _, p := range desc.GetPendingActivities() {
			seen = appendNew(seen, attemptEntries(p.GetActivityType().GetName(), p.GetAttempt(), p.GetLastStartedTime().AsTime(),
				p.GetLastFailure(), p.GetLastAttemptCompleteTime().AsTime())...)
		}
		entries, err := s.historyEntries(ctx, wid)
		if err != nil {
			return snapshot[Trace]{}, err
		}
		// A first attempt that simply succeeded needs no "running" line.
		live := slices.DeleteFunc(slices.Clone(seen), func(e TraceEntry) bool {
			return e.Kind == "wait" && slices.ContainsFunc(entries, func(h TraceEntry) bool {
				return h.Text == strings.Replace(e.Text, " attempt 1 running", " succeeded (attempt 1)", 1)
			})
		})
		all := append(live, entries...)
		slices.SortStableFunc(all, func(a, b TraceEntry) int { return a.At.Compare(b.At) })
		final := desc.GetWorkflowExecutionInfo().GetStatus() != enumspb.WORKFLOW_EXECUTION_STATUS_RUNNING
		return snapshot[Trace]{value: Trace{WorkflowID: wid, Entries: all, Final: final}, version: int64(len(all))*2 + boolInt(final), final: final}, nil
	})
}

// attemptEntries describes a retrying activity: the previous attempt's failure and the attempt now running.
func attemptEntries(name string, attempt int32, started time.Time, last *failurepb.Failure, lastDone time.Time) []TraceEntry {
	var out []TraceEntry
	if attempt > 1 && last != nil {
		switch { // a timed-out attempt has no completion time: it ended just before the next start, or by now
		case lastDone.Unix() > 0:
		case started.Unix() > 0:
			lastDone = started.Add(-time.Millisecond)
		default:
			lastDone = time.Now()
		}
		out = append(out, TraceEntry{lastDone, "fail", fmt.Sprintf("%s attempt %d failed: %s", name, attempt-1, failureText(last))})
	}
	if !started.IsZero() && started.Unix() > 0 {
		out = append(out, TraceEntry{started, "wait", fmt.Sprintf("%s attempt %d running", name, attempt)})
	}
	return out
}

// appendNew adds entries whose text hasn't been recorded yet.
func appendNew(seen []TraceEntry, entries ...TraceEntry) []TraceEntry {
	for _, e := range entries {
		if !slices.ContainsFunc(seen, func(s TraceEntry) bool { return s.Text == e.Text }) {
			seen = append(seen, e)
		}
	}
	return seen
}

// historyEntries turns the workflow history into readable lines.
func (s *Server) historyEntries(ctx context.Context, wid string) ([]TraceEntry, error) {
	names, attempts := map[int64]string{}, map[int64]int32{}
	paying := false
	var out []TraceEntry
	it := s.temporal.GetWorkflowHistory(ctx, wid, "", false, enumspb.HISTORY_EVENT_FILTER_TYPE_ALL_EVENT)
	for it.HasNext() {
		e, err := it.Next()
		if err != nil {
			return nil, err
		}
		switch e.GetEventType() {
		case enumspb.EVENT_TYPE_ACTIVITY_TASK_SCHEDULED:
			names[e.GetEventId()] = e.GetActivityTaskScheduledEventAttributes().GetActivityType().GetName()
		case enumspb.EVENT_TYPE_ACTIVITY_TASK_STARTED:
			attempts[e.GetEventId()] = e.GetActivityTaskStartedEventAttributes().GetAttempt()
		}
		// Hold timers left over once payment starts fire with no effect, so they're noise here.
		if paying && e.GetEventType() == enumspb.EVENT_TYPE_TIMER_FIRED {
			continue
		}
		if entry, ok := describeEvent(e, names, attempts); ok {
			paying = paying || entry.Text == "Update Pay accepted"
			out = append(out, entry)
		}
	}
	return out, nil
}

// describeEvent names the events worth showing; the rest are Temporal bookkeeping.
func describeEvent(e *historypb.HistoryEvent, names map[int64]string, attempts map[int64]int32) (TraceEntry, bool) {
	at := e.GetEventTime().AsTime()
	switch e.GetEventType() {
	case enumspb.EVENT_TYPE_WORKFLOW_EXECUTION_STARTED:
		return TraceEntry{at, "info", "Order workflow started"}, true
	case enumspb.EVENT_TYPE_WORKFLOW_EXECUTION_UPDATE_ACCEPTED:
		return TraceEntry{at, "info", "Update " + e.GetWorkflowExecutionUpdateAcceptedEventAttributes().GetAcceptedRequest().GetInput().GetName() + " accepted"}, true
	case enumspb.EVENT_TYPE_TIMER_STARTED:
		d := e.GetTimerStartedEventAttributes().GetStartToFireTimeout().AsDuration().Round(time.Second)
		return TraceEntry{at, "info", fmt.Sprintf("Hold timer set for %s", d)}, true
	case enumspb.EVENT_TYPE_TIMER_FIRED:
		return TraceEntry{at, "fail", "Hold timer fired"}, true
	case enumspb.EVENT_TYPE_ACTIVITY_TASK_COMPLETED:
		a := e.GetActivityTaskCompletedEventAttributes()
		return TraceEntry{at, "ok", fmt.Sprintf("%s succeeded (attempt %d)", names[a.GetScheduledEventId()], attempts[a.GetStartedEventId()])}, true
	case enumspb.EVENT_TYPE_ACTIVITY_TASK_FAILED:
		a := e.GetActivityTaskFailedEventAttributes()
		return TraceEntry{at, "fail", fmt.Sprintf("%s failed for good (attempt %d): %s", names[a.GetScheduledEventId()], attempts[a.GetStartedEventId()], failureText(a.GetFailure()))}, true
	case enumspb.EVENT_TYPE_ACTIVITY_TASK_TIMED_OUT:
		a := e.GetActivityTaskTimedOutEventAttributes()
		return TraceEntry{at, "fail", fmt.Sprintf("%s gave up after attempt %d: %s", names[a.GetScheduledEventId()], attempts[a.GetStartedEventId()], failureText(a.GetFailure()))}, true
	case enumspb.EVENT_TYPE_WORKFLOW_EXECUTION_COMPLETED:
		return TraceEntry{at, "ok", "Order workflow completed"}, true
	}
	return TraceEntry{}, false
}

var attemptSuffix = regexp.MustCompile(` \(attempt \d+\)$`)

// failureText names a failure in a few words: the timeout kind, or the root error without its attempt suffix.
func failureText(f *failurepb.Failure) string {
	for ; f != nil; f = f.GetCause() {
		if t := f.GetTimeoutFailureInfo(); t != nil {
			return fmt.Sprintf("timed out (%s)", t.GetTimeoutType())
		}
		if f.GetCause() == nil {
			return attemptSuffix.ReplaceAllString(f.GetMessage(), "")
		}
	}
	return ""
}

func boolInt(b bool) int64 {
	if b {
		return 1
	}
	return 0
}
