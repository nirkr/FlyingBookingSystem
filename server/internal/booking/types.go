// Package booking holds the types, names and pure rules shared by the workflows, activities and API.
package booking

import "time"

const TaskQueue = "flight-booking"

// Workflow, query and update names.
const (
	QueryOrderStatus = "GetStatus"
	QuerySeatMap     = "GetSeatMap"

	UpdateOrderSeats = "UpdateSeats"
	UpdatePay        = "Pay"
	UpdateCancel     = "Cancel"

	UpdateReplaceHold  = "ReplaceHold"
	UpdateConfirmSeats = "ConfirmSeats"
	UpdateReleaseSeats = "ReleaseSeats"
)

func FlightWorkflowID(flightID string) string { return "flight-" + flightID }

func OrderWorkflowID(orderID string) string { return "order-" + orderID }

type SeatID string

type SeatStatus string

const (
	SeatAvailable SeatStatus = "AVAILABLE"
	SeatHeld      SeatStatus = "HELD"
	SeatBooked    SeatStatus = "BOOKED"
)

type OrderStatus string

const (
	OrderCreated       OrderStatus = "CREATED"
	OrderSeatsHeld     OrderStatus = "SEATS_HELD"
	OrderPaying        OrderStatus = "PAYING"
	OrderConfirmed     OrderStatus = "CONFIRMED"
	OrderPaymentFailed OrderStatus = "PAYMENT_FAILED"
	OrderExpired       OrderStatus = "EXPIRED"
	OrderCancelled     OrderStatus = "CANCELLED"
)

// IsFinal reports whether the order can no longer change.
func (s OrderStatus) IsFinal() bool {
	return s == OrderConfirmed || s == OrderPaymentFailed || s == OrderExpired || s == OrderCancelled
}

type Airport struct {
	Code string `json:"code"`
	City string `json:"city"`
}

// Flight is a static catalog entry; seats are Rows × Columns, e.g. "12A"; Price is the USD fare per seat.
type Flight struct {
	ID          string    `json:"id"`
	Number      string    `json:"number"`
	Origin      string    `json:"origin"`
	Destination string    `json:"destination"`
	DepartsAt   time.Time `json:"departsAt"`
	ArrivesAt   time.Time `json:"arrivesAt"`
	Price       int       `json:"price"`
	Rows        int       `json:"rows"`
	Columns     []string  `json:"columns"`
}

type SeatState struct {
	Status    SeatStatus `json:"status"`
	OrderID   string     `json:"orderId,omitempty"`
	HoldUntil time.Time  `json:"holdUntil,omitzero"` // zero while the order pays: the hold never expires
}

type SeatMap map[SeatID]SeatState

// FlightState is FlightWorkflow's whole state and its ContinueAsNew input.
type FlightState struct {
	FlightID string  `json:"flightId"`
	Seats    SeatMap `json:"seats"`
	Version  int64   `json:"version"`
}

// OrderInput starts an OrderWorkflow.
type OrderInput struct {
	OrderID      string        `json:"orderId"`
	FlightID     string        `json:"flightId"`
	Fare         int           `json:"fare"`
	HoldDuration time.Duration `json:"holdDuration"`
}

// OrderState is OrderWorkflow's state, returned by the status query and the updates.
type OrderState struct {
	OrderID          string      `json:"orderId"`
	FlightID         string      `json:"flightId"`
	Status           OrderStatus `json:"status"`
	Seats            []SeatID    `json:"seats"`
	Fare             int         `json:"fare"`
	Total            int         `json:"total"`
	ExpiresAt        time.Time   `json:"expiresAt,omitzero"`
	FailureReason    string      `json:"failureReason,omitempty"`
	ConfirmationCode string      `json:"confirmationCode,omitempty"`
	Version          int64       `json:"version"`
}

type ReplaceHoldRequest struct {
	FlightID  string    `json:"flightId"`
	OrderID   string    `json:"orderId"`
	Seats     []SeatID  `json:"seats"`
	HoldUntil time.Time `json:"holdUntil"`
}

// FlightOrderRequest targets one order's seats on one flight.
type FlightOrderRequest struct {
	FlightID string `json:"flightId"`
	OrderID  string `json:"orderId"`
}

type PaymentRequest struct {
	OrderID string `json:"orderId"`
	Code    string `json:"code"`
}
