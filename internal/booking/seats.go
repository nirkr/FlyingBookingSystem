package booking

import (
	"fmt"
	"maps"
	"slices"
	"time"
)

// NewSeatMap builds an all-available seat map for a flight.
func NewSeatMap(f Flight) SeatMap {
	seats := make(SeatMap, f.Rows*len(f.Columns))
	for row := 1; row <= f.Rows; row++ {
		for _, col := range f.Columns {
			seats[SeatID(fmt.Sprintf("%d%s", row, col))] = SeatState{Status: SeatAvailable}
		}
	}
	return seats
}

// CheckHold returns an error unless orderID may hold every requested seat at now.
func CheckHold(m SeatMap, orderID string, requested []SeatID, now time.Time) error {
	if len(requested) == 0 {
		return NewError(ErrTypeInvalidRequest, "select at least one seat")
	}
	if len(slices.Compact(slices.Sorted(slices.Values(requested)))) != len(requested) {
		return NewError(ErrTypeInvalidRequest, "duplicate seats in request")
	}
	if unknown := slices.DeleteFunc(slices.Clone(requested), func(id SeatID) bool { _, ok := m[id]; return ok }); len(unknown) > 0 {
		return NewError(ErrTypeUnknownSeat, "unknown seats: %v", unknown)
	}
	if taken := slices.DeleteFunc(slices.Clone(requested), func(id SeatID) bool { return isFreeFor(m[id], orderID, now) }); len(taken) > 0 {
		return NewSeatsTakenError(taken)
	}
	return nil
}

// ApplyHold makes requested the order's full held set: seats it no longer wants are freed. A zero holdUntil pins the hold.
func ApplyHold(m SeatMap, orderID string, requested []SeatID, holdUntil time.Time) SeatMap {
	out := ReleaseOrder(m, orderID)
	for _, id := range requested {
		out[id] = SeatState{Status: SeatHeld, OrderID: orderID, HoldUntil: holdUntil}
	}
	return out
}

// ReleaseOrder frees the seats orderID holds; booked seats stay booked.
func ReleaseOrder(m SeatMap, orderID string) SeatMap {
	return mapSeats(m, heldBy(orderID), free)
}

// ConfirmOrder books the seats orderID holds and returns how many it booked.
func ConfirmOrder(m SeatMap, orderID string) (SeatMap, int) {
	held := heldBy(orderID)
	out := mapSeats(m, held, func(s SeatState) SeatState { return SeatState{Status: SeatBooked, OrderID: s.OrderID} })
	return out, countSeats(m, held)
}

// HasBooking reports whether orderID already has booked seats.
func HasBooking(m SeatMap, orderID string) bool {
	return anySeat(m, func(s SeatState) bool { return s.Status == SeatBooked && s.OrderID == orderID })
}

// ReleaseExpired frees every hold whose deadline has passed.
func ReleaseExpired(m SeatMap, now time.Time) SeatMap {
	return mapSeats(m, func(s SeatState) bool { return isExpired(s, now) }, free)
}

// HasExpired reports whether any hold has passed its deadline.
func HasExpired(m SeatMap, now time.Time) bool {
	return anySeat(m, func(s SeatState) bool { return isExpired(s, now) })
}

// NextExpiry returns the earliest hold deadline, if any seat is held.
func NextExpiry(m SeatMap) (time.Time, bool) {
	var next time.Time
	for _, s := range m {
		if s.Status == SeatHeld && !s.HoldUntil.IsZero() && (next.IsZero() || s.HoldUntil.Before(next)) {
			next = s.HoldUntil
		}
	}
	return next, !next.IsZero()
}

func heldBy(orderID string) func(SeatState) bool {
	return func(s SeatState) bool { return s.Status == SeatHeld && s.OrderID == orderID }
}

func free(SeatState) SeatState { return SeatState{Status: SeatAvailable} }

func isFreeFor(s SeatState, orderID string, now time.Time) bool {
	return s.Status == SeatAvailable || (s.Status == SeatHeld && (s.OrderID == orderID || isExpired(s, now)))
}

func isExpired(s SeatState, now time.Time) bool {
	return s.Status == SeatHeld && !s.HoldUntil.IsZero() && !s.HoldUntil.After(now)
}

// mapSeats returns a copy of m with change applied to seats matching match.
func mapSeats(m SeatMap, match func(SeatState) bool, change func(SeatState) SeatState) SeatMap {
	out := maps.Clone(m)
	for id, s := range m {
		if match(s) {
			out[id] = change(s)
		}
	}
	return out
}

func anySeat(m SeatMap, match func(SeatState) bool) bool {
	for _, s := range m {
		if match(s) {
			return true
		}
	}
	return false
}

func countSeats(m SeatMap, match func(SeatState) bool) int {
	n := 0
	for _, s := range m {
		if match(s) {
			n++
		}
	}
	return n
}
