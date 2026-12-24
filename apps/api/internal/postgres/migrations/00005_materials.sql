-- +goose Up
CREATE TABLE materials (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE,
    description text NOT NULL DEFAULT '',
    properties text NOT NULL DEFAULT '',
    advantages text NOT NULL DEFAULT '',
    limitations text NOT NULL DEFAULT '',
    applications text NOT NULL DEFAULT ''
);

INSERT INTO materials (name, description, properties, advantages, limitations, applications) VALUES
('PLA', 'Мелкие детали и декор', 'Жёсткий пластик для помещений.',
 'Хорошо передаёт мелкие детали.', 'При ударе может треснуть, а в нагретой машине — потерять форму.',
 'Фигурка, макет здания, настольная подставка'),
('PETG', 'Детали для частого использования', 'Слегка пружинит.',
 'Переносит удары и нагрев лучше, чем PLA.', 'Для постоянного сгибания лучше выбрать TPU.',
 'Зажим, держатель инструмента, корпус датчика'),
('TPU', 'Гибкие детали', 'Сгибается и восстанавливает форму.',
 'Смягчает удары.', 'Жёсткость зависит от марки. Для твёрдой опоры не подходит.',
 'Чехол, мягкая ножка, защита кабеля'),
('ABS', 'Нагрев и удары', 'Жёсткий ударопрочный пластик.',
 'Выдерживает более сильный нагрев, чем PLA и PETG.', 'На солнце со временем становится хрупким.',
 'Ручка прибора, кожух, крышка отсека'),
('ASA', 'Постоянное использование на улице', 'Устойчив к ультрафиолету.',
 'Дольше сохраняет прочность на солнце, чем ABS.', 'При печати крупных плоских деталей возможна деформация.',
 'Садовая табличка, уличный корпус, крепление на фасад');

-- Keep existing custom stock and printer profiles usable until their descriptions are added.
INSERT INTO materials (name)
SELECT material FROM spools UNION SELECT material FROM print_profiles
ON CONFLICT (name) DO NOTHING;

ALTER TABLE spools ADD CONSTRAINT spools_material_fk
    FOREIGN KEY (material) REFERENCES materials(name) ON UPDATE CASCADE;
ALTER TABLE print_profiles ADD CONSTRAINT print_profiles_material_fk
    FOREIGN KEY (material) REFERENCES materials(name) ON UPDATE CASCADE;

-- +goose Down
ALTER TABLE print_profiles DROP CONSTRAINT print_profiles_material_fk;
ALTER TABLE spools DROP CONSTRAINT spools_material_fk;
DROP TABLE materials;
