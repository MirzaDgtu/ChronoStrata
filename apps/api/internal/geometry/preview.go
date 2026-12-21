package geometry

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"math"
)

// Orthographic wireframes. Base64 PNGs stay behind the model's owner check.
func (m *Model) preview() {
	v := m.Positions
	for _, axes := range [][2]int{{0, 1}, {0, 2}, {1, 2}} {
		x, y := axes[0], axes[1]
		minX, maxX, minY, maxY := v[x], v[x], v[y], v[y]
		for i := 0; i < len(v); i += 3 {
			minX = min(minX, v[i+x])
			maxX = max(maxX, v[i+x])
			minY = min(minY, v[i+y])
			maxY = max(maxY, v[i+y])
		}
		scale := 224 / max(maxX-minX, maxY-minY)
		img := image.NewGray(image.Rect(0, 0, 256, 256))
		point := func(i int) (float64, float64) {
			return 128 + (v[i+x]-(maxX+minX)/2)*scale, 128 - (v[i+y]-(maxY+minY)/2)*scale
		}
		stride := 9 * max(1, (len(v)/9+3999)/4000)
		for i := 0; i < len(v); i += stride {
			for j := range 3 {
				a, b := point(i + 3*j)
				c, d := point(i + 3*((j+1)%3))
				steps := max(1, int(math.Ceil(max(math.Abs(c-a), math.Abs(d-b)))))
				for k := 0; k <= steps; k++ {
					t := float64(k) / float64(steps)
					img.SetGray(int(a+(c-a)*t), int(b+(d-b)*t), color.Gray{Y: 230})
				}
			}
		}
		var buf bytes.Buffer
		if png.Encode(&buf, img) == nil {
			m.Views = append(m.Views, base64.StdEncoding.EncodeToString(buf.Bytes()))
		}
	}
}
