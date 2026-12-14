package booking

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestQuote(t *testing.T) {
	tests := []struct {
		name       string
		passengers int
		bag        BaggageID
		want       int
	}{
		{"no seats", 0, BaggageChecked, 0},
		{"free baggage", 2, BaggagePersonal, 2 * 300},
		{"paid baggage per passenger", 3, BaggageChecked, 3 * (300 + 60)},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			bag, ok := FindBaggage(tt.bag)
			require.True(t, ok)
			require.Equal(t, tt.want, Quote(300, tt.passengers, bag))
		})
	}
	_, ok := FindBaggage("SURFBOARD")
	require.False(t, ok)
}
