package seed

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

var start = time.Date(2027, 1, 10, 15, 0, 0, 0, time.UTC)

func TestSearch(t *testing.T) {
	catalog := NewCatalog(start)
	day := func(d int) time.Time { return start.AddDate(0, 0, d) }
	tests := []struct {
		name    string
		query   Query
		wantIDs []string
	}{
		{"one day, two daily flights", Query{"TLV", "JFK", day(0), day(0)}, []string{"LY001-20270110", "LY003-20270110"}},
		{"date range is inclusive", Query{"TLV", "ATH", day(1), day(3)}, []string{"LY541-20270111", "LY541-20270112", "LY541-20270113"}},
		{"direction matters", Query{"ATH", "TLV", day(0), day(0)}, []string{"LY542-20270110"}},
		{"no such route", Query{"ATH", "BKK", day(0), day(5)}, []string{}},
		{"before the schedule", Query{"TLV", "ATH", day(-5), day(-1)}, []string{}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ids := []string{}
			for _, f := range catalog.Search(tt.query) {
				ids = append(ids, f.ID)
			}
			require.Equal(t, tt.wantIDs, ids)
		})
	}
}

func TestCatalogIsStable(t *testing.T) {
	a, b := NewCatalog(start), NewCatalog(start.Add(5*time.Hour))
	f, ok := a.Find("LY315-20270112")
	require.True(t, ok)
	g, _ := b.Find("LY315-20270112")
	require.Equal(t, f, g, "same date, same flight and fare")
	require.Equal(t, f.DepartsAt.Add(h(5, 25)), f.ArrivesAt)
	_, ok = a.Find("LY315-20200101")
	require.False(t, ok)
}
