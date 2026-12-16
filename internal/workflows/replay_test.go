package workflows

import (
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
	"go.temporal.io/sdk/worker"
)

// TestReplayRecordedHistories replays real histories from the compose stack; a failure means a change broke running workflows.
func TestReplayRecordedHistories(t *testing.T) {
	replayer := worker.NewWorkflowReplayer()
	replayer.RegisterWorkflow(OrderWorkflow)
	replayer.RegisterWorkflow(FlightWorkflow)
	for _, file := range []string{"order_confirmed.json", "flight_race.json"} {
		t.Run(file, func(t *testing.T) {
			require.NoError(t, replayer.ReplayWorkflowHistoryFromJSONFile(nil, filepath.Join("testdata", file)))
		})
	}
}
