package shop

import (
	"github.com/google/uuid"
)

// The pilot estimates material by triangle count, not slicer toolpaths.
// Keep at least one milligram of the base for the interior.
func (item part) filament(unit int64, faces int) (map[string]int64, error) {
	if item.Paint == nil {
		return map[string]int64{item.Spool: unit}, nil
	}
	paint := item.Paint
	if len(paint.Spools) < 1 || len(paint.Spools) > 3 || faces < 1 || len(paint.Faces) != faces {
		return nil, invalid
	}
	counts := [4]int64{}
	for _, i := range paint.Faces {
		if int(i) > len(paint.Spools) {
			return nil, invalid
		}
		counts[i]++
	}
	amounts := map[string]int64{item.Spool: max(1, (unit*counts[0]+int64(faces)-1)/int64(faces))}
	for i, id := range paint.Spools {
		parsed, err := uuid.Parse(id)
		if err != nil || parsed.String() != id || amounts[id] != 0 || counts[i+1] == 0 {
			return nil, invalid
		}
		amounts[id] = (unit*counts[i+1] + int64(faces) - 1) / int64(faces)
	}
	return amounts, nil
}
