package geometry

import (
	"math"
	"sort"
)

// 3MF transforms are row-major 4x3 matrices, applied to row vectors.
// Coordinates and translations are already expressed in mm.
type matrix [12]float64

var identity = matrix{1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0}

func (a matrix) apply(v point) (out point) {
	for j := range 3 {
		out[j] = v[0]*a[j] + v[1]*a[3+j] + v[2]*a[6+j] + a[9+j]
	}
	return out
}

func (a matrix) then(b matrix) (out matrix) {
	for i := 0; i < 12; i += 3 {
		for j := range 3 {
			out[i+j] = a[i]*b[j] + a[i+1]*b[3+j] + a[i+2]*b[6+j]
		}
	}
	for j := range 3 {
		out[9+j] += b[9+j]
	}
	return out
}

func (a matrix) determinant() float64 {
	return a[0]*(a[4]*a[8]-a[5]*a[7]) - a[1]*(a[3]*a[8]-a[5]*a[6]) + a[2]*(a[3]*a[7]-a[4]*a[6])
}

type instance struct {
	mesh      *object
	transform matrix
}

func (p *project) assemble(m *Model) error {
	// Bound both depth and total visits, including fan-out through shared subtrees.
	var visits int
	uses := map[*object]int{}
	var expand func(reference, int) error
	var instances []instance
	expand = func(ref reference, depth int) error {
		visits++
		if depth > 32 || visits > 2048 {
			return invalid
		}
		if !p.loaded[ref.key.file] {
			if err := p.read(m, ref.key.file, false); err != nil {
				return err
			}
		}
		obj := p.objects[ref.key]
		if obj == nil {
			return invalid
		}
		if len(obj.components) == 0 {
			det := ref.transform.determinant()
			if det == 0 || !finite(det) {
				return invalid
			}
			instances = append(instances, instance{obj, ref.transform})
			uses[obj]++
			return nil
		}
		for _, child := range obj.components {
			child.transform = child.transform.then(ref.transform)
			if err := expand(child, depth+1); err != nil {
				return err
			}
		}
		return nil
	}
	var builds [][]instance
	for _, ref := range p.build {
		instances = nil
		if err := expand(ref, 0); err != nil {
			return err
		}
		builds = append(builds, instances)
	}
	if p.painted {
		m.Warnings = append(m.Warnings, "3mf_paint_ignored")
	}
	var total int
	for obj, n := range uses {
		total += n * len(obj.faces)
	}
	if total > maxFaces {
		if err := reduce(uses); err != nil {
			return err
		}
		m.Warnings = append(m.Warnings, PreviewOnly)
		m.FaceColors = nil
		total = 0
		for obj, n := range uses {
			total += n * len(obj.faces)
		}
	}
	m.Positions = make([]float64, 0, total*9)
	for _, build := range builds {
		start := len(m.Positions)
		color := build[0].mesh.color
		for _, inst := range build {
			obj := inst.mesh
			if obj.color != color {
				return invalid
			}
			if len(obj.slots) > 0 {
				if len(builds) != 1 || len(build) != 1 {
					return invalid
				}
				m.FaceSlots = obj.slots
			}
			mirrored := inst.transform.determinant() < 0
			for _, face := range obj.faces {
				if mirrored {
					face[1], face[2] = face[2], face[1]
				}
				for _, idx := range face {
					v := inst.transform.apply(obj.vertices[idx])
					m.Positions = append(m.Positions, v[:]...)
				}
			}
		}
		if err := m.finish(start, color); err != nil {
			return err
		}
	}
	return nil
}

const maxPreviewFaces = 350_000

// Split the preview budget between occurrences. Small meshes keep their
// original triangles; reduce each large mesh once before placing its copies.
func reduce(uses map[*object]int) error {
	limit := sort.Search(maxPreviewFaces+1, func(cap int) bool {
		total := 0
		for obj, n := range uses {
			total += n * min(cap, len(obj.faces))
		}
		return total > maxPreviewFaces
	}) - 1
	for obj := range uses {
		obj.slots = nil
		if len(obj.faces) <= limit {
			continue
		}
		if err := obj.simplify(limit); err != nil {
			return err
		}
	}
	return nil
}

func bounds(vertices []point) (point, point) {
	lo, hi := vertices[0], vertices[0]
	for _, v := range vertices {
		for j := range 3 {
			lo[j] = min(lo[j], v[j])
			hi[j] = max(hi[j], v[j])
		}
	}
	return lo, hi
}

// Cluster nearby vertices and drop collapsed or duplicate triangles. Preserve
// the original mesh extents so that copies keep their size and local origin.
func (o *object) simplify(limit int) error {
	lo, hi := bounds(o.vertices)
	remap := make([]uint32, len(o.vertices))
	for grid := min(64, int(math.Sqrt(float64(limit)/6))); grid >= 2; grid = grid * 4 / 5 {
		cells := make([]uint32, grid*grid*grid)
		var points []point
		var counts []int
		for i, v := range o.vertices {
			cell := 0
			for j := range 3 {
				cell *= grid
				if hi[j] > lo[j] {
					cell += min(grid-1, int((v[j]-lo[j])/(hi[j]-lo[j])*float64(grid)))
				}
			}
			if cells[cell] == 0 {
				points = append(points, point{})
				counts = append(counts, 0)
				cells[cell] = uint32(len(points))
			}
			idx := cells[cell] - 1
			remap[i] = idx
			counts[idx]++
			for j := range 3 {
				points[idx][j] += v[j]
			}
		}
		var faces []triangle
		seen := map[triangle]bool{}
		for _, f := range o.faces {
			a, b, c := remap[f[0]], remap[f[1]], remap[f[2]]
			if a == b || b == c || c == a {
				continue
			}
			for a > b || a > c {
				a, b, c = b, c, a
			}
			key := triangle{a, b, c}
			if !seen[key] {
				seen[key] = true
				faces = append(faces, key)
				if len(faces) > limit {
					break
				}
			}
		}
		if len(faces) > limit {
			continue
		}
		if len(faces) == 0 {
			return invalid
		}
		for i := range points {
			for j := range 3 {
				points[i][j] /= float64(counts[i])
			}
		}
		low, high := bounds(points)
		for i, v := range points {
			for j := range 3 {
				if high[j] > low[j] {
					points[i][j] = lo[j] + (v[j]-low[j])/(high[j]-low[j])*(hi[j]-lo[j])
				}
			}
		}
		o.vertices, o.faces = points, faces
		return nil
	}
	return invalid
}
