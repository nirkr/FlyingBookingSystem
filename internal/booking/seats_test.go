package booking

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

var now = time.Date(2027, 1, 1, 12, 0, 0, 0, time.UTC)

func testMap() SeatMap {
	return SeatMap{
		"1A": {Status: SeatAvailable},
		"1B": {Status: SeatHeld, OrderID: "alice", HoldUntil: now.Add(time.Minute)},
		"1C": {Status: SeatHeld, OrderID: "carol", HoldUntil: now.Add(-time.Second)},
		"1D": {Status: SeatBooked, OrderID: "dave"},
		"1E": {Status: SeatHeld, OrderID: "erin"},
	}
}

func TestCheckHold(t *testing.T) {
	tests := []struct {
		name      string
		orderID   string
		requested []SeatID
		wantType  string
		wantTaken []SeatID
	}{
		{"free seat", "bob", []SeatID{"1A"}, "", nil},
		{"own held seat", "alice", []SeatID{"1A", "1B"}, "", nil},
		{"expired hold is free", "bob", []SeatID{"1C"}, "", nil},
		{"held by another order", "bob", []SeatID{"1A", "1B"}, ErrTypeSeatsTaken, []SeatID{"1B"}},
		{"booked", "bob", []SeatID{"1D"}, ErrTypeSeatsTaken, []SeatID{"1D"}},
		{"pinned hold never frees", "bob", []SeatID{"1E"}, ErrTypeSeatsTaken, []SeatID{"1E"}},
		{"unknown seat", "bob", []SeatID{"9Z"}, ErrTypeUnknownSeat, nil},
		{"empty", "bob", nil, ErrTypeInvalidRequest, nil},
		{"duplicates", "bob", []SeatID{"1A", "1A"}, ErrTypeInvalidRequest, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := CheckHold(testMap(), tt.orderID, tt.requested, now)
			if tt.wantType == "" {
				require.NoError(t, err)
				return
			}
			errType, ok := ErrorType(err)
			require.True(t, ok)
			require.Equal(t, tt.wantType, errType)
			if tt.wantTaken != nil {
				taken, ok := TakenSeats(err)
				require.True(t, ok)
				require.Equal(t, tt.wantTaken, taken)
			}
		})
	}
}

func TestSeatTransitions(t *testing.T) {
	until := now.Add(15 * time.Minute)
	tests := []struct {
		name  string
		apply func(SeatMap) SeatMap
		want  map[SeatID]SeatStatus
	}{
		{"replace hold frees dropped seats", func(m SeatMap) SeatMap { return ApplyHold(m, "alice", []SeatID{"1A"}, until) },
			map[SeatID]SeatStatus{"1A": SeatHeld, "1B": SeatAvailable, "1D": SeatBooked}},
		{"release only touches own holds", func(m SeatMap) SeatMap { return ReleaseOrder(m, "alice") },
			map[SeatID]SeatStatus{"1B": SeatAvailable, "1C": SeatHeld, "1D": SeatBooked}},
		{"confirm books own holds", func(m SeatMap) SeatMap { out, _ := ConfirmOrder(m, "alice"); return out },
			map[SeatID]SeatStatus{"1B": SeatBooked, "1C": SeatHeld}},
		{"sweep frees expired holds", func(m SeatMap) SeatMap { return ReleaseExpired(m, now) },
			map[SeatID]SeatStatus{"1B": SeatHeld, "1C": SeatAvailable, "1D": SeatBooked, "1E": SeatHeld}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			original := testMap()
			got := tt.apply(original)
			for id, status := range tt.want {
				require.Equal(t, status, got[id].Status, id)
			}
			require.Equal(t, testMap(), original, "input map must not change")
		})
	}
}

func TestExpiryHelpers(t *testing.T) {
	m := testMap()
	next, ok := NextExpiry(m)
	require.True(t, ok)
	require.Equal(t, now.Add(-time.Second), next)
	require.True(t, HasExpired(m, now))
	require.False(t, HasExpired(ReleaseExpired(m, now), now))

	_, confirmed := ConfirmOrder(m, "alice")
	require.Equal(t, 1, confirmed)
	_, ok = NextExpiry(SeatMap{"1A": {Status: SeatAvailable}})
	require.False(t, ok)
}

func TestNewSeatMap(t *testing.T) {
	m := NewSeatMap(Flight{Rows: 2, Columns: []string{"A", "B"}})
	require.Len(t, m, 4)
	require.Equal(t, SeatAvailable, m["2B"].Status)
}
