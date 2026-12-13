// Package seed is the static flight catalog.
package seed

import (
	"time"

	"github.com/nirkr/FlyingBookingSystem/internal/booking"
)

var columns = []string{"A", "B", "C", "D", "E", "F"}

// Flights is the read-only catalog; its order is the order shown to users.
var Flights = []booking.Flight{
	{ID: "LY001", Number: "LY 001", Origin: "TLV", Destination: "JFK", DepartsAt: time.Date(2027, 1, 10, 0, 45, 0, 0, time.UTC), Rows: 20, Columns: columns},
	{ID: "LY315", Number: "LY 315", Origin: "TLV", Destination: "LHR", DepartsAt: time.Date(2027, 1, 11, 6, 15, 0, 0, time.UTC), Rows: 20, Columns: columns},
	{ID: "LY081", Number: "LY 081", Origin: "TLV", Destination: "BKK", DepartsAt: time.Date(2027, 1, 12, 21, 30, 0, 0, time.UTC), Rows: 20, Columns: columns},
}

// FindFlight looks a flight up by ID.
func FindFlight(id string) (booking.Flight, bool) {
	for _, f := range Flights {
		if f.ID == id {
			return f, true
		}
	}
	return booking.Flight{}, false
}
