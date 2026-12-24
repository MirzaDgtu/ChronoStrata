package shop

import (
	"encoding/json"
	"strings"
	"unicode/utf8"
)

type materialInput struct {
	Name, Description, Properties, Advantages, Limitations, Applications string
}

func saveMaterial(r *request) (any, error) {
	m, err := parse[materialInput](r)
	if err != nil {
		return nil, err
	}
	for _, field := range []*string{&m.Name, &m.Description, &m.Properties, &m.Advantages, &m.Limitations, &m.Applications} {
		*field = strings.TrimSpace(*field)
		if *field == "" || strings.ContainsRune(*field, 0) || utf8.RuneCountInString(*field) > 1000 {
			return nil, invalid
		}
	}
	if utf8.RuneCountInString(m.Name) > 80 {
		return nil, invalid
	}
	if r.id == "" {
		return r.resource(`INSERT INTO materials(name,description,properties,advantages,limitations,applications)
 VALUES($1,$2,$3,$4,$5,$6) RETURNING id`, m.Name, m.Description, m.Properties, m.Advantages, m.Limitations, m.Applications)
	}
	return r.resource(`UPDATE materials SET name=$1,description=$2,properties=$3,advantages=$4,limitations=$5,applications=$6
 WHERE id=$7 RETURNING id`, m.Name, m.Description, m.Properties, m.Advantages, m.Limitations, m.Applications, r.id)
}

const materialsSQL = `SELECT COALESCE(jsonb_agg(m ORDER BY m.name),'[]')
 FROM (SELECT id,name,description,properties,advantages,limitations,applications FROM materials) m`

func listMaterials(r *request) (any, error) {
	var rows json.RawMessage
	err := r.row(materialsSQL).Scan(&rows)
	return object{"materials": rows}, err
}
