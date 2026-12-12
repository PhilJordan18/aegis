# ADR-021 — Ouverture à distance d’une cellule par un Manager

**Statut :** ACCEPTED — accepté par Jimmy et Philippe le 12 décembre 2026, avec les cinq amendements et les valeurs par défaut consignés ci-dessous  
**Date de consignation :** 12 décembre 2026  
**Décideurs :** Yoël Jimmy Razafindretsa (proposition); Philippe Jordan Monfouayi Mba et Yoël Jimmy Razafindretsa (acceptation)  
**Périmètre :** backend, contrat REST (doc 09), états de `LockerOperation` (docs 03 et 05), flux (doc 06), modèle physique (doc 08), administration Web. Le contrat MQTT (doc 10) et le firmware ne changent pas.  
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

## Décision

1. **Nouveau type d’opération `MANAGER_OPEN`.** Un Manager (rôle `ADMIN`) crée une
   `LockerOperation` de type `MANAGER_OPEN` sur une cellule. Elle naît directement `AUTHORIZED`
   (`authorizedAt = createdAt`, `expiresAt = authorizedAt + 120 s`, `localProofValidatedAt` nul) :
   pas de défi QR, pas de réservation, pas de prêt. C’est l’unique exception à la règle « toute
   ouverture exige une preuve locale », et elle est réservée au Manager.
2. **Instantané de l’actif placé.** À la création, l’opération enregistre l’actif actuellement placé
   dans la cellule (`assetId`) et son identifiant `RFID_UHF` actif (`expectedAssetIdentifierId`).
   Les deux sont nuls seulement si la cellule n’a aucun placement actif; l’identifiant est nul
   aussi si l’actif placé n’a aucun identifiant `RFID_UHF` actif. L’instantané garde valides les
   gardes existantes qui portent sur l’actif, dont le refus de déplacer un actif pendant une
   opération non terminale.
3. **Même commande, même hub.** L’ouverture part comme un `UNLOCK_COMPARTMENT` ordinaire portant
   l’`operationId` (doc 10 §9), créé dans la même transaction que l’opération, sans défi consommé :
   le hub ne connaît pas le type d’opération et applique les mêmes contrôles (expiration, une seule
   ouverture active, cellule connectée, porte dans un état sûr, déduplication). Un rejet sûr du hub
   termine aussitôt l’opération en `FAILED`, comme pour un retrait. Le contrat MQTT et le firmware
   sont inchangés; la règle « le device n’accorde jamais l’autorisation » est conservée, puisque
   c’est toujours le backend qui décide.
4. **Aucun écran du hub.** Une ouverture Manager ne crée aucune instruction d’écran : ni QR, ni
   `DISPLAY_OPERATION_STATUS` à sa fin, que le firmware n’accepte que pour `CHECKOUT` et `RETURN`
   (doc 10). Le Manager suit l’opération dans l’administration Web.
5. **Gardes à la création** (refus sans opération ni commande), dans cet ordre :
   - rôle `ADMIN` (sinon `403 FORBIDDEN` du filtre de sécurité) et corps valide : **motif
     obligatoire**, 10 à 500 caractères après suppression des espaces extérieurs, et **mot de passe
     courant** non vide (sinon `400 VALIDATION_ERROR`);
   - **mot de passe courant vérifié** contre le compte, avec le budget de tentatives du changement
     personnel de mot de passe (doc 09 §10.7) : un mot de passe faux donne
     `400 PASSWORD_CURRENT_INVALID`, le budget épuisé `429 RATE_LIMITED`;
   - locker et cellule existants, la cellule appartenant au locker (sinon `404 RESOURCE_NOT_FOUND`);
   - limitation : une ouverture Manager par cellule toutes les 30 s et dix par Manager par heure,
     comptées sur les opérations `MANAGER_OPEN` déjà créées, quelle que soit leur issue; au-delà
     `429 RATE_LIMITED` avec `Retry-After`;
   - hub `ONLINE`; sinon `503 LOCKER_OFFLINE`;
   - aucune opération non terminale sur le **locker** (retrait, retour ou ouverture Manager,
     `AWAITING_LOCAL_PROOF` compris), règle existante de sérialisation par locker; sinon
     `409 LOCKER_OPERATION_IN_PROGRESS`. Une ouverture Manager n’interrompt jamais une opération
     en cours.

   Les plages d’exploitation et l’absence d’anomalie ouverte ne sont volontairement pas vérifiées :
   elles encadrent les réservations des techniciens, et l’ouverture Manager sert justement à
   intervenir après une anomalie. L’état de la cellule (connexion, porte, serrure, lecteur) est
   contrôlé par le hub, dont le rejet sûr termine l’opération.
6. **Après l’ouverture, une vérification physique, jamais un changement de possession.** La
   fenêtre physique de 120 s et la chaîne accusé, ouverture, fermeture puis scan stable (doc 05 §5,
   doc 06 §10.3) s’appliquent comme à une opération ordinaire. Dès l’ouverture, la présence des
   actifs de la cellule devient `UNKNOWN` jusqu’au premier scan qualifiant (règle existante, doc 06
   §4.2). Issue, détaillée en doc 06 §10.3.3 :
   - actif placé non prêté lu, aucun autre tag, ou cellule vide sans aucun tag : `CONFIRMED`;
   - actif placé non prêté absent : `ANOMALY` `EXPECTED_ASSET_NOT_OBSERVED`;
   - tag d’un actif en prêt ouvert lu dans la cellule, y compris l’actif placé lui-même s’il est
     prêté : `ANOMALY` `ASSET_PRESENT_WITH_ACTIVE_LOAN`;
   - tout autre tag étranger ou inconnu lu de façon stable : `ANOMALY` `UNEXPECTED_ASSET_OBSERVED`;
   - porte non refermée ou aucun scan utilisable à l’échéance : `ANOMALY` comme pour une opération
     ordinaire (`DOOR_NOT_CLOSED_BEFORE_EXPIRY`, `DEVICE_OFFLINE_DURING_OPERATION`, ou
     `INCONSISTENT_PHYSICAL_STATE` pour un lecteur défaillant ou une localisation ambiguë).
   Une ouverture Manager ne crée, ne clôt et ne modifie jamais un prêt ni une réservation. Remettre
   un actif en ordre passe ensuite par le traitement de l’anomalie (doc 05 §6) ou par un retrait ou
   un retour normal.
7. **Audit.** Chaque demande qui atteint le service, acceptée ou refusée, est journalisée : Manager,
   instant, locker, cellule, motif, code de refus éventuel; l’issue suit par les événements
   ordinaires de l’opération. Un refus est retourné par le service puis traduit en erreur HTTP,
   pour que son audit soit validé avec la transaction (même principe que l’autorisation locale,
   doc 09 §15.5). Un corps invalide refusé avant le service et un technicien refusé par le filtre de
   sécurité suivent le comportement existant, sans audit particulier. Le motif et l’audit ne sont
   jamais effacés (invariant de non-effacement de l’historique). Le mot de passe n’est jamais
   persisté ni journalisé : l’idempotence ne garde que le hash SHA-256 de la requête canonique.
8. **Interface.** L’administration Web propose « Ouvrir à distance » sur chaque cellule (vue du
   locker et vue de l’actif placé). Une boîte de confirmation demande le motif et le mot de passe,
   rappelle que l’ouverture est tracée, puis suit l’opération par polling (ADR-006).

## Amendements adoptés à l’acceptation

Le 12 décembre 2026, Jimmy et Philippe ont accepté la proposition avec ces amendements, intégrés
ci-dessus :

1. **Pas d’écran de statut du hub** pour `MANAGER_OPEN` (point 4) : le firmware n’accepte
   `DISPLAY_OPERATION_STATUS` que pour `CHECKOUT` et `RETURN`; MQTT et firmware restent inchangés.
2. **Garde d’opération active au niveau du locker** (point 5), par l’index existant
   `ux_locker_operations_one_open_per_locker`, `AWAITING_LOCAL_PROOF` compris, avec le code existant
   `409 LOCKER_OPERATION_IN_PROGRESS` au lieu de `409 OPERATION_IN_PROGRESS`.
3. **Codes d’erreur existants réutilisés** : `503 LOCKER_OFFLINE` au lieu de
   `409 LOCKER_NOT_ONLINE`, et `400 PASSWORD_CURRENT_INVALID` (ADR-020) pour un mot de passe faux.
   Aucun code nouveau.
4. **Instantané de l’actif placé** (point 2) au lieu d’un `assetId` toujours nul.
5. **Exception nommée dans le doc 09 §25**, qui interdit les routes de déverrouillage : la route
   `manager-openings` en est l’unique exception.

Valeurs par défaut adoptées en même temps : aucune colonne `initiatedByRole` (le type et
`userId` suffisent); limites comptées sur les lignes d’opération déjà créées; mots de passe faux
comptés dans le budget du changement personnel de mot de passe et son verrouillage; gardes
d’horaire et d’anomalie ouverte non appliquées; refus audités par un résultat retourné; rejet sûr
du hub terminant l’opération aussitôt, comme un retrait.

## Options écartées

| Option | Raison |
|---|---|
| Statu quo : levier mécanique seulement | Exige une présence physique et ouvre sans aucune trace ni vérification par scan |
| Bouton « ouvrir » sans motif ni ressaisie | Une session volée ou un poste laissé ouvert suffirait à ouvrir n’importe quelle cellule |
| Nouvelle commande MQTT `MAINTENANCE_UNLOCK` | Change le contrat device et le firmware sans gain : le hub n’a pas à distinguer qui a autorisé l’ouverture |
| Prêt ou retour implicite selon le scan | Ferait d’une intervention un changement de possession sans le technicien concerné; contraire à « retrait et retour exigent une confirmation physique cohérente » dans leur propre flux |
| Ouverture Manager prioritaire sur une opération en cours | Rendrait l’issue de l’opération interrompue indécidable (doc 05 §5) |
| Écran de statut du hub pour l’ouverture Manager | Exige un changement du firmware, que cette décision exclut |

## Conséquences

- **Scope (doc 02) :** l’exclusion « aucune ouverture sans preuve locale » reçoit une exception
  nommée, réservée au Manager. Le doc 10 garde l’exclusion des commandes de maintenance, puisque
  aucune nouvelle commande n’est ajoutée.
- **Données (doc 08) :** migration `V013` à un seul propriétaire : type `MANAGER_OPEN`, `asset_id`
  et `expected_asset_identifier_id` nullables pour ce type seulement, colonne `reason` non nulle
  pour ce type seulement, exemption de la preuve locale. Aucun nouveau type d’audit.
- **Contrats :** doc 09, nouvelle route
  `POST /api/v1/admin/lockers/{lockerId}/compartments/{compartmentId}/manager-openings`
  (`202`, `400`, `403`, `404`, `409`, `429`, `503`); `AdminLockerOperationView` porte `reason`
  et un `assetId`/`asset` nul pour une cellule vide (seule exception à la règle R7 de #48);
  docs 03, 05 et 06 mis à jour.
- **Sécurité :** la vérification renforcée et la limitation bornent l’usage d’une session
  compromise; l’audit permet de répondre « qui a ouvert, quand, pourquoi ». Le risque résiduel
  (un Manager malveillant) est assumé : il est visible et tracé, alors que le levier ne l’est pas.
- **Coût :** backend, base, Web et tests; aucun travail firmware.

## Vérification

- Refus sans opération ni commande : technicien, mot de passe erroné, motif absent ou trop court,
  locker hors ligne, opération active sur le locker, dépassement de la limite.
- Banc staging : ouverture de A1 depuis la console en moins de 5 s, fermeture, scan, `CONFIRMED`;
  actif retiré pendant l’ouverture : `ANOMALY` `EXPECTED_ASSET_NOT_OBSERVED`, prêt inchangé.
- Aucune ligne de prêt ni de réservation n’est créée ou modifiée par une ouverture Manager (test
  d’intégration).
- Aucune instruction d’écran n’est créée pour une ouverture Manager.
- L’audit contient chaque demande qui atteint le service, y compris refusée.
