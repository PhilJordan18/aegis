# 12 décembre 2026 — Banc du hub avec cellule locale

Travail lié à l’issue #42 (hub et cellule A1 sur les broches du hub) et à #45 (écran CYD).
Assistance IA : diagnostic électrique et radio sur le banc, flashage après vérification de
l’adresse MAC, lecture des journaux série, modifications firmware avec leurs tests hôtes,
rédaction de l’ADR-021 proposé (#277) et de l’issue #276.

## Ce qui a changé

- Firmware du hub 0.5.1 : cellule A1 servie par le hub (`LOCAL_CELL 1`), serrure en MLI 12/19
  sur l’alimentation de 19 V, écran de vérification des composants au démarrage (`SHOW_BOOT`,
  aussi côté CYD), nouveau scan des cellules à la connexion, lecteur UHF réglé sur la bande
  américaine au démarrage.
- Câblage du banc consigné dans `firmware/locker-controller/README.md` (« Bench wiring »).
- Preuves du banc dans `firmware/bench/checkout-e2e/EVIDENCE-2026-12-12.md`.
- ADR-021 (ouverture à distance par un Manager) proposé, non accepté; aucun code ne l’applique.

Aucun contrat REST ou MQTT, aucune migration ni aucun service staging n’a été modifié. La trame
interne hub ↔ CYD gagne la commande `SHOW_BOOT` (0x05), documentée dans les deux README.

## Vérification

- Tests hôtes : `firmware/locker-controller/tests/host/run.sh` et
  `firmware/display-node/tests/host/run.sh`, réussis à chaque commit.
- Staging : retour confirmé à 18:07, retrait confirmé à 21:06, retour confirmé à 21:08 (UTC);
  un retrait terminé en anomalie à 21:12, expliqué dans le fichier de preuves.

## Erreurs de l’assistance corrigées pendant la séance

- L’assistance a d’abord affirmé que l’écran CYD exigeait son propre USB, puis que le lecteur M5
  était détruit : les deux étaient faux (alimentation par le 5 V du hub; lecteur sain sur 19 V).
- L’explication « scan de démarrage perdu » ne justifiait qu’une attente de 30 s; la vraie cause
  du blocage était la portée du lecteur (bande chinoise, câbles sur l’antenne) et le contact du
  verrou.
