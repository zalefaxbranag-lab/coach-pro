-- Élan (coach-pro) : seau privé des fichiers chiffrés (notes vocales, photos envoyées entre un coach et son élève).
-- Aucune règle d'accès : seule la fonction Edge coachpro-sync y accède, avec la clé secrète du projet.
insert into storage.buckets (id, name, public, file_size_limit) values ('coachpro-sync', 'coachpro-sync', false, 9000000) on conflict (id) do nothing;
