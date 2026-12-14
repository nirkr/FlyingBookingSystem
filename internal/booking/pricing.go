package booking

import "slices"

type BaggageID string

const (
	BaggagePersonal BaggageID = "PERSONAL"
	BaggageCabin    BaggageID = "CABIN"
	BaggageChecked  BaggageID = "CHECKED"
)

// BaggageOption is a per-passenger allowance; Price is in whole USD.
type BaggageOption struct {
	ID     BaggageID `json:"id"`
	Label  string    `json:"label"`
	Detail string    `json:"detail"`
	Price  int       `json:"price"`
}

// BaggageOptions is the fixed baggage menu, cheapest first.
var BaggageOptions = []BaggageOption{
	{ID: BaggagePersonal, Label: "Personal item", Detail: "Small bag under the seat · 40×30×15 cm"},
	{ID: BaggageCabin, Label: "Cabin bag", Detail: "Personal item + overhead bag up to 8 kg", Price: 35},
	{ID: BaggageChecked, Label: "Checked bag", Detail: "Cabin bag + one checked bag up to 23 kg", Price: 60},
}

func FindBaggage(id BaggageID) (BaggageOption, bool) {
	i := slices.IndexFunc(BaggageOptions, func(b BaggageOption) bool { return b.ID == id })
	if i < 0 {
		return BaggageOption{}, false
	}
	return BaggageOptions[i], true
}

// Quote is the order total: every passenger pays the fare plus their baggage.
func Quote(fare int, passengers int, bag BaggageOption) int {
	return passengers * (fare + bag.Price)
}
