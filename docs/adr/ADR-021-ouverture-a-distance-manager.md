# ADR-021 — Ouverture à distance d’une cellule par un Manager

**Statut :** PROPOSED — proposé par Jimmy le 12 décembre 2026; à accepter ou rejeter par Jimmy et Philippe avant toute implémentation  
**Date de consignation :** 12 décembre 2026  
**Décideurs :** Yoël Jimmy Razafindretsa (proposition); Philippe Jordan Monfouayi Mba et Yoël Jimmy Razafindretsa (arbitrage)  
**Périmètre :** backend, contrat REST (doc 09), états de `LockerOperation` (docs 03 et 05), flux (doc 06), administration Web. Le contrat MQTT (doc 10) et le firmware ne changent pas.  
**Issue :** [#277](https://github.com/PhilJordan18/aegis/issues/277)

## Contexte

Le scope (doc 02) pose qu’aucune ouverture n’a lieu sans preuve locale : une réservation distante ne
déverrouille jamais le locker, et seule la consommation d’un défi QR affiché sur le hub (ADR-009)
crée une commande `UNLOCK_COMPARTMENT`. Le doc 10 exclut explicitement les « commandes de
maintenance à distance ».

Les essais sur banc du 12 décembre 2026 montrent un besoin que ce modèle ne couvre pas. Après une
anomalie (par exemple un retrait terminé en `INCONSISTENT_PHYSICAL_STATE` parce que le tag était
encore lu après la fermeture), un Manager doit pouvoir vérifier ou remettre en ordre le contenu
d’une cellule. Aujourd’hui, la seule voie est le levier d’urgence mécanique : il exige d’être sur
place, ne laisse aucune trace et ouvre la porte sans que le backend le sache, ce qui fragilise
davantage la chaîne de possession qu’une ouverture tracée.

## Décision proposée

1. **Nouveau type d’opération `MANAGER_OPEN`.** Un Manager crée une `LockerOperation` de type
   `MANAGER_OPEN` sur une cellule. Elle naît directement `AUTHORIZED` : pas de défi QR, pas de
   réservation, pas d’actif attendu unique (`assetId` nul pour ce type). C’est l’unique exception
   à la règle « toute ouverture exige une preuve locale », et elle est réservée au rôle Manager.
2. **Même commande, même hub.** L’ouverture part comme un `UNLOCK_COMPARTMENT` ordinaire portant
   l’`operationId` (doc 10 §9) : le hub ne connaît pas le type d’opération et applique les mêmes
   contrôles (expiration, une seule ouverture active, cellule connectée, porte dans un état sûr,
   déduplication). Le contrat MQTT et le firmware sont inchangés; la règle « le device n’accorde
   jamais l’autorisation » est conservée, puisque c’est toujours le backend qui décide.
3. **Gardes à la création** (refus sans commande) :
   - rôle Manager actif, **mot de passe courant ressaisi** dans la requête (vérification renforcée,
     pas de session seule);
   - **motif obligatoire**, 10 à 500 caractères;
   - locker `ONLINE`; sinon `409 LOCKER_NOT_ONLINE`;
   - aucune opération active (retrait, retour ou ouverture Manager) sur la cellule; sinon
     `409 OPERATION_IN_PROGRESS`. Une ouverture Manager n’interrompt jamais une opération en cours;
   - limitation : une ouverture par cellule toutes les 30 s et dix par Manager par heure; au-delà
     `429` avec `Retry-After`.
   « À tout moment » signifie hors des plages d’exploitation comprises : ces plages encadrent les
   réservations des techniciens, pas l’intervention d’un Manager.
4. **Après l’ouverture, une vérification physique, jamais un changement de possession.** La
   fenêtre physique de 120 s et la règle de fermeture puis de scan (doc 05 §5) s’appliquent comme
   à une opération ordinaire. Dès l’ouverture, tout actif placé dans la cellule passe en présence
   `UNKNOWN` jusqu’au premier scan utilisable. Issue :
   - tous les actifs placés et non prêtés sont lus, aucun autre tag : `CONFIRMED`;
   - un actif placé et non prêté manque : `ANOMALY` `EXPECTED_ASSET_NOT_OBSERVED`;
   - un actif en prêt est lu dans la cellule : `ANOMALY` `ASSET_PRESENT_WITH_ACTIVE_LOAN`;
   - un actif placé ailleurs, ou un tag inconnu, est lu : `ANOMALY` `UNEXPECTED_ASSET_OBSERVED`;
   - porte non refermée ou aucun scan utilisable à l’échéance : `ANOMALY` comme pour une opération
     ordinaire (`DOOR_NOT_CLOSED_BEFORE_EXPIRY`, `INCONSISTENT_PHYSICAL_STATE`).
   Une ouverture Manager ne crée, ne clôt et ne modifie jamais un prêt ni une réservation. Remettre
   un actif en ordre passe ensuite par le traitement de l’anomalie (doc 05 §6) ou par un retrait ou
   un retour normal.
5. **Audit.** Chaque demande, acceptée ou refusée, est journalisée : Manager, instant, locker,
   cellule, motif, motif de refus éventuel, issue de l’opération. Le motif et l’audit ne sont jamais
   effacés (invariant de non-effacement de l’historique).
6. **Interface.** L’administration Web propose « Ouvrir à distance » sur chaque cellule (vue du
   locker et vue de l’actif placé). Une boîte de confirmation demande le motif et le mot de passe,
   rappelle que l’ouverture est tracée, puis suit l’opération par polling (ADR-006).

## Options écartées

| Option | Raison |
|---|---|
| Statu quo : levier mécanique seulement | Exige une présence physique et ouvre sans aucune trace ni vérification par scan |
| Bouton « ouvrir » sans motif ni ressaisie | Une session volée ou un poste laissé ouvert suffirait à ouvrir n’importe quelle cellule |
| Nouvelle commande MQTT `MAINTENANCE_UNLOCK` | Change le contrat device et le firmware sans gain : le hub n’a pas à distinguer qui a autorisé l’ouverture |
| Prêt ou retour implicite selon le scan | Ferait d’une intervention un changement de possession sans le technicien concerné; contraire à « retrait et retour exigent une confirmation physique cohérente » dans leur propre flux |
| Ouverture Manager prioritaire sur une opération en cours | Rendrait l’issue de l’opération interrompue indécidable (doc 05 §5) |

## Conséquences

- **Scope (doc 02) :** l’exclusion « aucune ouverture sans preuve locale » reçoit une exception
  nommée, réservée au Manager. Le doc 10 garde l’exclusion des commandes de maintenance, puisque
  aucune nouvelle commande n’est ajoutée.
- **Données :** type `MANAGER_OPEN`, `assetId` nul pour ce type, colonnes `reason` et
  `initiatedByRole`; une migration Flyway avec un seul propriétaire.
- **Contrats :** doc 09, nouvelle route
  `POST /api/v1/admin/lockers/{lockerId}/compartments/{compartmentId}/manager-openings`
  (`202`, `400`, `403`, `409`, `429`); docs 03, 05 et 06 mis à jour.
- **Sécurité :** la vérification renforcée et la limitation bornent l’usage d’une session
  compromise; l’audit permet de répondre « qui a ouvert, quand, pourquoi ». Le risque résiduel
  (un Manager malveillant) est assumé : il est visible et tracé, alors que le levier ne l’est pas.
- **Coût :** backend, base, Web et tests; aucun travail firmware.

## Vérification

- Refus sans commande publiée : technicien, mot de passe erroné, motif absent ou trop court,
  locker hors ligne, opération active sur la cellule, dépassement de la limite.
- Banc staging : ouverture de A1 depuis la console en moins de 5 s, fermeture, scan, `CONFIRMED`;
  actif retiré pendant l’ouverture : `ANOMALY` `EXPECTED_ASSET_NOT_OBSERVED`, prêt inchangé.
- Aucune ligne de prêt ni de réservation n’est créée ou modifiée par une ouverture Manager (test
  d’intégration).
- L’audit contient chaque demande, y compris refusée.
