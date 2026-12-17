// Package seed is the static flight catalog: a daily schedule generated from fixed routes.
package seed

import (
	"fmt"
	"slices"
	"time"

	"github.com/nirkr/FlyingBookingSystem/backend/internal/booking"
)

// ScheduleDays is how far ahead the catalog lists flights.
const ScheduleDays = 60

var columns = []string{"A", "B", "C", "D", "E", "F"}

// Airports is sorted by city for display.
var Airports = []booking.Airport{
	{Code: "ATH", City: "Athens"},
	{Code: "BKK", City: "Bangkok"},
	{Code: "LHR", City: "London"},
	{Code: "JFK", City: "New York"},
	{Code: "CDG", City: "Paris"},
	{Code: "TLV", City: "Tel Aviv"},
}

// route is one daily flight; departs is the UTC time of day.
type route struct {
	number           int
	origin, dest     string
	departs, flies   time.Duration
	fare, fareSpread int
}

func h(hours, minutes int) time.Duration {
	return time.Duration(hours)*time.Hour + time.Duration(minutes)*time.Minute
}

var routes = []route{
	{1, "TLV", "JFK", h(0, 45), h(12, 10), 690, 180},
	{3, "TLV", "JFK", h(10, 30), h(12, 25), 640, 220},
	{2, "JFK", "TLV", h(22, 15), h(10, 35), 710, 180},
	{315, "TLV", "LHR", h(6, 15), h(5, 25), 240, 120},
	{317, "TLV", "LHR", h(15, 40), h(5, 30), 210, 140},
	{316, "LHR", "TLV", h(13, 0), h(4, 55), 250, 120},
	{323, "TLV", "CDG", h(7, 50), h(4, 50), 220, 110},
	{324, "CDG", "TLV", h(14, 20), h(4, 25), 230, 110},
	{541, "TLV", "ATH", h(9, 10), h(2, 5), 120, 80},
	{542, "ATH", "TLV", h(12, 40), h(1, 55), 125, 80},
	{81, "TLV", "BKK", h(21, 30), h(10, 50), 580, 200},
	{82, "BKK", "TLV", h(23, 55), h(11, 40), 600, 200},
}

// Catalog is the read-only flight list for a fixed window, ordered by departure.
type Catalog struct {
	flights []booking.Flight
}

// NewCatalog lists every route on each of the ScheduleDays days starting at from's UTC date.
func NewCatalog(from time.Time) Catalog {
	start := startOfDay(from)
	var flights []booking.Flight
	for day := range ScheduleDays {
		date := start.AddDate(0, 0, day)
		for _, r := range routes {
			flights = append(flights, r.flight(date, day))
		}
	}
	slices.SortFunc(flights, func(a, b booking.Flight) int { return a.DepartsAt.Compare(b.DepartsAt) })
	return Catalog{flights: flights}
}

// flight is the route on one date; the fare varies by day but is stable for a given date.
func (r route) flight(date time.Time, day int) booking.Flight {
	departs := date.Add(r.departs)
	return booking.Flight{
		ID:          fmt.Sprintf("LY%03d-%s", r.number, date.Format("20060102")),
		Number:      fmt.Sprintf("LY %03d", r.number),
		Origin:      r.origin,
		Destination: r.dest,
		DepartsAt:   departs,
		ArrivesAt:   departs.Add(r.flies),
		Price:       r.fare + (date.YearDay()*37+r.number*11)%r.fareSpread,
		Rows:        20,
		Columns:     columns,
	}
}

// Query filters flights by route and by departure date, inclusive on both ends.
type Query struct {
	Origin, Destination string
	DateFrom, DateTo    time.Time
}

// Search returns the matching flights, earliest first.
func (c Catalog) Search(q Query) []booking.Flight {
	from, until := startOfDay(q.DateFrom), startOfDay(q.DateTo).AddDate(0, 0, 1)
	matches := []booking.Flight{}
	for _, f := range c.flights {
		if f.Origin == q.Origin && f.Destination == q.Destination && !f.DepartsAt.Before(from) && f.DepartsAt.Before(until) {
			matches = append(matches, f)
		}
	}
	return matches
}

func (c Catalog) Find(id string) (booking.Flight, bool) {
	i := slices.IndexFunc(c.flights, func(f booking.Flight) bool { return f.ID == id })
	if i < 0 {
		return booking.Flight{}, false
	}
	return c.flights[i], true
}

func startOfDay(t time.Time) time.Time { return t.UTC().Truncate(24 * time.Hour) }
