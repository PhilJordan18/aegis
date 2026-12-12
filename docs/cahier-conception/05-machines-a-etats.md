# Aegis — Machines à états métier

**Cours :** 420-5X7-SO — Écosystème connecté
**Session :** Automne 2026
**Équipe :** Philippe Jordan Monfouayi Mba et Yoël Jimmy Razafindretsa
**Date de révision :** 16 septembre 2026
**Mise à jour ciblée :** 23 septembre 2026 — statut du délai QR aligné sur l’ADR-009; transitions inchangées.
**Mise à jour ciblée :** 12 décembre 2026 — opération `MANAGER_OPEN` née `AUTHORIZED` (§5.1 à §5.5, §9.2, §10), [ADR-021](../adr/ADR-021-ouverture-a-distance-manager.md) accepté (#277); aucun nouvel état.
**Version :** 1.2 — contrôle local QR et étoile
**Statut :** Proposition à valider en équipe

---

## 1. Rôle du document

Ce document définit les cycles de vie métier du P0 d’Aegis.

Il précise :

- les états autorisés;
- les événements qui provoquent une transition;
- les conditions nécessaires;
- les effets transactionnels;
- les états terminaux;
- le comportement attendu en cas d’échec, d’expiration, de doublon ou d’incertitude physique.

Les machines décrites sont :

1. Reservation;
2. Loan;
3. LockerOperation;
4. Anomaly.

La readiness, la disponibilité, le retard et l’état en ligne du locker ne possèdent pas leur propre machine : ce sont des valeurs dérivées.

---

## 2. Principes communs

### 2.1 Autorité

Seul le backend Spring Boot peut appliquer une transition métier.

Le Web, iOS, MQTT et le locker peuvent :

- demander une action;
- transmettre une commande;
- produire une observation;
- afficher un résultat.

Ils ne peuvent jamais imposer directement un nouvel état à une réservation, un prêt, une opération ou une anomalie.

### 2.2 Atomicité

Une transition et ses effets obligatoires sont enregistrés dans une même transaction PostgreSQL.

Exemples :

- confirmer un retrait confirme l’opération, accomplit la réservation et crée le prêt;
- confirmer un retour confirme l’opération et complète le prêt;
- créer une anomalie termine l’opération concernée et bloque la conclusion silencieuse du workflow.

Si un effet obligatoire échoue, toute la transaction est annulée.

### 2.3 Idempotence

Chaque commande ou événement possède un identifiant stable. Un événement déjà traité peut être reconnu et audité, mais ne peut pas produire une deuxième transition.

Toute tentative de transition vérifie également l’état courant attendu. Une transition déjà appliquée retourne le résultat existant au lieu de répéter ses effets.

### 2.4 États terminaux

| Concept | États terminaux |
|---|---|
| Reservation | FULFILLED, CANCELLED, EXPIRED |
| Loan | COMPLETED |
| LockerOperation | CONFIRMED, FAILED, EXPIRED, ANOMALY |
| Anomaly | RESOLVED |

Un objet terminal n’est jamais réactivé. Une nouvelle tentative crée une nouvelle LockerOperation ou une nouvelle Anomaly.

---

## 3. Machine à états de Reservation

### 3.1 Vue

```mermaid
stateDiagram-v2
    direction TB
    [*] --> ACTIVE : réservation acceptée
    ACTIVE --> FULFILLED : retrait confirmé
    ACTIVE --> CANCELLED : annulation valide
    ACTIVE --> EXPIRED : échéance atteinte
    FULFILLED --> [*]
    CANCELLED --> [*]
    EXPIRED --> [*]
```

### 3.2 Définition des états

| État | Signification | Effet sur l’actif |
|---|---|---|
| ACTIVE | L’actif est réservé au technicien jusqu’à reservedUntil | La disponibilité dérivée est RESERVED |
| FULFILLED | Le retrait a été physiquement confirmé et un prêt a été créé | La disponibilité dérivée devient BORROWED |
| CANCELLED | Le technicien a annulé avant le retrait | L’actif peut redevenir AVAILABLE après recalcul |
| EXPIRED | La fenêtre est terminée sans retrait confirmé | L’actif peut redevenir AVAILABLE après recalcul |

### 3.3 Transitions

| État source | Événement | Garde obligatoire | État cible | Effets |
|---|---|---|---|---|
| Création | Demande acceptée | Utilisateur actif, rôle TECHNICIAN, actif READY, fenêtre valide, aucune réservation ACTIVE concurrente | ACTIVE | Enregistrer createdAt, reservedFrom, reservedUntil et l’audit |
| ACTIVE | CHECKOUT confirmé | LockerOperation CHECKOUT cohérente et prêt créé dans la même transaction | FULFILLED | Enregistrer fulfilledAt |
| ACTIVE | Annulation du titulaire | Aucun CHECKOUT déjà autorisé ou incertain; invalider atomiquement toute attente QR | CANCELLED | Enregistrer cancelledAt et recalculer la disponibilité |
| ACTIVE | reservedUntil atteint | Aucun retrait confirmé et aucune opération CHECKOUT déjà autorisée ou incertaine; terminer une éventuelle attente QR | EXPIRED | Enregistrer expiredAt et recalculer la disponibilité |

### 3.4 Règles de cohérence

- Une réservation refusée n’est jamais créée comme ACTIVE.
- Un technicien ne possède au plus qu’une réservation ACTIVE.
- Un actif ne possède au plus qu’une réservation ACTIVE.
- reservedFrom et reservedUntil appartiennent à la même plage d’exploitation ouverte.
- Une réservation FULFILLED n’expire jamais après coup.
- L’échéance d’une réservation ne termine jamais un Loan.
- Une opération CHECKOUT autorisée obtient sa propre fenêtre de 120 secondes.
- Tant qu’un CHECKOUT déjà autorisé non terminal ou physiquement incertain existe, l’expiration de la réservation est différée afin d’éviter une course entre le minuteur et la preuve physique.
- Lorsque cette opération se termine sans retrait, la réservation reste ACTIVE si sa fenêtre est encore valide; sinon elle passe à EXPIRED.

---

## 4. Machine à états de Loan

### 4.1 Parcours nominal

```mermaid
stateDiagram-v2
    direction TB
    [*] --> ACTIVE : CHECKOUT confirmé
    ACTIVE --> RETURN_PENDING : retour autorisé
    RETURN_PENDING --> COMPLETED : RETURN confirmé
    COMPLETED --> [*]
```

Le retour vers ACTIVE après un échec sûr est défini dans la table de transitions plutôt que dans le diagramme afin de conserver une lecture linéaire.

### 4.2 Définition des états

| État | Signification | Responsabilité |
|---|---|---|
| ACTIVE | L’actif a été retiré et demeure attribué au technicien | Le titulaire reste responsable de l’actif |
| RETURN_PENDING | Une opération de retour est autorisée ou la réalité physique doit encore être clarifiée | L’actif demeure BORROWED et indisponible |
| COMPLETED | Le retour de l’actif attendu a été physiquement confirmé | La chaîne de possession est terminée |

### 4.3 Transitions

| État source | Événement | Garde obligatoire | État cible | Effets |
|---|---|---|---|---|
| Création | CHECKOUT confirmé | Reservation FULFILLED et LockerOperation CHECKOUT CONFIRMED | ACTIVE | Enregistrer checkedOutAt, dueAt et checkoutOperationId |
| ACTIVE | RETURN autorisé | Défi du titulaire consommé, locker disponible, horaire valide, aucune autre opération de retour active | RETURN_PENDING | Enregistrer returnRequestedAt et autoriser la LockerOperation RETURN préparée |
| RETURN_PENDING | RETURN confirmé | Actif attendu présent de manière stable dans la bonne cellule et porte refermée | COMPLETED | Enregistrer returnedAt et returnOperationId |
| RETURN_PENDING | Échec sûr avant ouverture | Aucune ouverture, aucune exécution possible et état physique connu inchangé | ACTIVE | Fermer l’opération en FAILED ou EXPIRED et permettre une nouvelle tentative |
| RETURN_PENDING | Interaction physique ou incertitude | Porte ouverte, commande possiblement exécutée, device perdu ou état incohérent | RETURN_PENDING | Terminer l’opération en ANOMALY et créer une Anomaly OPEN |
| RETURN_PENDING | Nouvelle tentative de récupération | Opération précédente terminale, aucune autre tentative active et correction physique amorcée | RETURN_PENDING | Créer une nouvelle LockerOperation RETURN |
| RETURN_PENDING | Correction prouvant qu’aucun dépôt n’a eu lieu | Porte fermée, actif attendu absent et chaîne de possession inchangée | ACTIVE | Résoudre l’anomalie et maintenir le titulaire comme responsable |

### 4.4 Règle validée pour les échecs de retour

```mermaid
sequenceDiagram
    participant M as Aegis Mobile
    participant A as API Spring
    participant O as LockerOperation
    participant L as Loan
    participant N as Anomaly

    M->>A: Valider le QR du retour préparé
    A->>O: Consommer le défi et autoriser RETURN
    A->>L: Passer à RETURN_PENDING
    alt Échec avant ouverture et état physique sûr
        A->>O: FAILED ou EXPIRED
        A->>L: Revenir à ACTIVE
        A-->>M: Nouvelle tentative permise
    else Ouverture ou incertitude physique
        A->>O: ANOMALY
        A->>N: Créer OPEN
        A->>L: Maintenir RETURN_PENDING
        A-->>M: Intervention requise
    end
```

### 4.5 Retard

Le dépassement de dueAt ne provoque aucune transition.

Le prêt :

- reste ACTIVE ou RETURN_PENDING;
- reçoit la propriété dérivée overdue = true;
- maintient l’actif BORROWED;
- demeure visible dans l’audit et les interfaces;
- ne passe à COMPLETED qu’après une preuve de retour cohérente.

### 4.6 Récupération après anomalie

Une LockerOperation terminée en ANOMALY reste terminale.

Après correction physique :

- si la preuve démontre qu’aucun dépôt n’a eu lieu et que l’actif demeure absent de la cellule, le Loan peut revenir à ACTIVE;
- si un nouveau workflow RETURN confirme le dépôt de l’actif attendu, le Loan passe à COMPLETED;
- si la réalité demeure incertaine, le Loan reste RETURN_PENDING;
- une nouvelle tentative utilise toujours une nouvelle LockerOperation;
- la preuve ayant permis la récupération est liée à l’Anomaly et auditée.

Règle P0, décidée le 21 novembre 2026 (#67) : la reprise d’un retour est admise une fois les anomalies liées aux retours du prêt acquittées, sans tentative concurrente et si les autres gardes passent. Le prêt reste `RETURN_PENDING` jusqu’à la preuve cohérente de la reprise, qui le termine et résout les anomalies liées dans une même transaction auditée. Le retour du prêt à `ACTIVE` par une preuve d’absence reste hors P0. Conditions et échecs répétés : `06` §13.4.

---

## 5. Machine à états de LockerOperation

### 5.1 Parcours nominal

```mermaid
stateDiagram-v2
    direction TB
    [*] --> REQUESTED : action utilisateur
    REQUESTED --> AWAITING_LOCAL_PROOF : défi créé
    AWAITING_LOCAL_PROOF --> AUTHORIZED : QR consommé et règles revalidées
    [*] --> AUTHORIZED : MANAGER_OPEN créée (ADR-021)
    AUTHORIZED --> COMMAND_SENT : commande publiée
    COMMAND_SENT --> COMMAND_ACKNOWLEDGED : hub accepte
    COMMAND_ACKNOWLEDGED --> DOOR_OPENED : porte observée ouverte
    DOOR_OPENED --> OBSERVATION_RECEIVED : preuve physique reçue
    OBSERVATION_RECEIVED --> CONFIRMED : séquence cohérente
    CONFIRMED --> [*]
```

Les sorties anormales sont volontairement décrites dans une table séparée afin de ne pas transformer le diagramme en réseau de flèches.

Une opération `MANAGER_OPEN` (ADR-021) n’a ni `REQUESTED` ni `AWAITING_LOCAL_PROOF` : elle naît `AUTHORIZED`, puis suit le même parcours et les mêmes sorties anormales qu’un retrait ou un retour. Seules changent l’évaluation de la preuve (§5.4) et l’absence d’effet sur une réservation ou un prêt.

### 5.2 Définition des états

| État | Preuve nécessaire pour y entrer | Signification |
|---|---|---|
| REQUESTED | Demande utilisateur reçue | Une intention existe, mais aucune ouverture n’est encore permise |
| AWAITING_LOCAL_PROOF | Demande admissible et défi créé | Aucune commande de serrure; attente du scan local |
| AUTHORIZED | Défi affiché, valide et consommé; identité, accès, horaire, réservation ou prêt, readiness et absence de conflit validés. Pour `MANAGER_OPEN` : rôle `ADMIN`, mot de passe ressaisi, motif, limites, hub `ONLINE` et aucune autre opération non terminale sur le locker | Le backend autorise une commande limitée dans le temps |
| COMMAND_SENT | Publication MQTT réussie | La commande a quitté le backend |
| COMMAND_ACKNOWLEDGED | Accusé positif corrélé du hub | Le hub a accepté la commande, sans prouver l’ouverture |
| DOOR_OPENED | Observation DOOR_OPENED dans la cellule attendue | Une interaction physique a commencé |
| OBSERVATION_RECEIVED | Observation RFID et état de porte reçus | Le backend possède des éléments à évaluer |
| CONFIRMED | Séquence complète et cohérente | Le retrait ou le retour est confirmé; pour `MANAGER_OPEN`, le contenu de la cellule est conforme, sans effet sur une réservation ou un prêt |
| FAILED | Échec explicite sans incertitude physique | Aucun effet métier final n’est appliqué |
| EXPIRED | Délai écoulé avec certitude qu’aucune interaction physique ambiguë n’a eu lieu | L’opération n’est plus utilisable |
| ANOMALY | Interaction incohérente ou réalité physique incertaine | Une intervention et une preuve de correction sont nécessaires |

### 5.3 Transitions nominales

| Source | Événement | Garde | Cible | Jalon enregistré |
|---|---|---|---|---|
| REQUESTED | Préparation acceptée | Préconditions satisfaites | AWAITING_LOCAL_PROOF | Défi créé et instruction d’écran durable |
| AWAITING_LOCAL_PROOF | QR soumis par l’initiateur | Défi affiché, valide, lié à cette opération; toutes les gardes revalidées | AUTHORIZED | localProofValidatedAt = authorizedAt; expiresAt = authorizedAt + 120 s |
| [création] | Demande `MANAGER_OPEN` acceptée | Gardes de `06` §6.7 satisfaites | AUTHORIZED | authorizedAt = createdAt; expiresAt = authorizedAt + 120 s; localProofValidatedAt nul; commande créée dans la même transaction |
| AUTHORIZED | Publication MQTT réussie | Commande unique, cible précise, non expirée | COMMAND_SENT | commandSentAt |
| COMMAND_SENT | Accusé positif | messageId et operationId correspondent | COMMAND_ACKNOWLEDGED | acknowledgedAt |
| COMMAND_ACKNOWLEDGED | Porte ouverte | Bonne cellule et événement valide | DOOR_OPENED | Observation et horodatage |
| DOOR_OPENED | Observation reçue | Message valide, non dupliqué et corrélé | OBSERVATION_RECEIVED | PhysicalObservation |
| OBSERVATION_RECEIVED | Séquence complète | Porte refermée et tag attendu dans l’état requis | CONFIRMED | confirmedAt et effets métier atomiques |

Une demande `MANAGER_OPEN` refusée ne crée aucune opération : le refus est seulement audité (`06` §6.7).

### 5.4 Sorties anormales

| État courant | Situation | État terminal | Effet associé |
|---|---|---|---|
| REQUESTED | Authentification, accès, readiness, horaire, réservation ou prêt invalide | FAILED | Refus audité, aucune commande |
| AWAITING_LOCAL_PROOF | Défi expiré, y compris fermeture ou fin de réservation | EXPIRED | Aucune ouverture et aucun changement de prêt |
| AWAITING_LOCAL_PROOF | Annulation, 5 secrets erronés, redémarrage, perte de connexion ou garde devenue invalide | FAILED | Défi INVALIDATED; écran effacé; aucune commande |
| AUTHORIZED | Publication impossible avant toute possibilité d’exécution | FAILED | Aucun effet physique |
| AUTHORIZED | Délai dépassé avant publication | EXPIRED | Commande interdite |
| COMMAND_SENT | Hub rejette explicitement la commande sans déverrouiller | FAILED | COMMAND_REJECTED audité |
| COMMAND_SENT ou COMMAND_ACKNOWLEDGED | Délai dépassé, locker en ligne et porte certainement restée fermée | EXPIRED | Échec sûr |
| COMMAND_SENT ou COMMAND_ACKNOWLEDGED | Device hors ligne ou exécution impossible à déterminer | ANOMALY | DEVICE_OFFLINE_DURING_OPERATION |
| DOOR_OPENED | Porte non refermée avant expiresAt | ANOMALY | DOOR_NOT_CLOSED_BEFORE_EXPIRY |
| DOOR_OPENED ou OBSERVATION_RECEIVED | Actif attendu non observé | ANOMALY | EXPECTED_ASSET_NOT_OBSERVED |
| DOOR_OPENED ou OBSERVATION_RECEIVED | Mauvais actif observé | ANOMALY | UNEXPECTED_ASSET_OBSERVED |
| OBSERVATION_RECEIVED | Lectures contradictoires ou localisation ambiguë | ANOMALY | INCONSISTENT_PHYSICAL_STATE |

Pour un `CHECKOUT`, deux règles approuvées par Philippe le 11 novembre 2026 (#47) précisent la dernière ligne sans ajouter de transition. Elles s’appliquent seulement après une séquence de porte valide : accusé `ACCEPTED`, puis ouverture, puis fermeture de la cellule ciblée, dans la même session du hub.

1. Un scan sain et stable après la fermeture qui voit encore le tag attendu laisse la preuve incomplète : l’opération reste `OBSERVATION_RECEIVED` jusqu’à `expiresAt`, puis devient `ANOMALY` avec `INCONSISTENT_PHYSICAL_STATE`, sans prêt.
2. Un lecteur `FAULTED` ou `UNKNOWN` dans un scan de la cellule fait après la fermeture et qu’aucun événement de porte ne suit produit immédiatement `ANOMALY` avec `INCONSISTENT_PHYSICAL_STATE`, sans conclure à une présence ni à une absence. La règle s’applique dès que le scan est corrélé à l’opération et reçu après la fermeture dans la chaîne, même si sa fenêtre a commencé avant la fermeture (décision humaine du 21 novembre 2026, #67).

Deux précisions, décidées le même jour (#67), règlent la priorité entre ces cas :

- un tag étranger qui demeure dans la cellule n’empêche pas la confirmation de la sortie de l’actif attendu lorsque toutes les preuves de cet actif sont cohérentes (K14); il ne crée ni prêt ni anomalie pour ce tag;
- une localisation ambiguë de l’actif attendu (tag détecté dans une autre cellule depuis l’autorisation) interdit toute confirmation : `ANOMALY` avec `INCONSISTENT_PHYSICAL_STATE`, quelle que soit la lecture de la cellule ciblée.

La règle 2 et la localisation ambiguë valent aussi pour un `RETURN`. Pour un `RETURN`, un tag étranger contredit le retour seulement s’il est lu au moins trois fois par lui-même dans une fenêtre stabilisée, sans additionner les lectures ni compter un message dupliqué (`06` §10.3).

Pour une opération `MANAGER_OPEN` (ADR-021), la chaîne de porte, la règle 2 et la localisation ambiguë de l’actif placé non prêté s’appliquent de même. La lecture des tags suit `06` §10.3.3 :

| Scan sain et stable après la fermeture | Résultat |
|---|---|
| Actif placé non prêté lu, aucun tag étranger, ou cellule sans placement et aucun tag étranger | CONFIRMED, sans écriture de réservation ni de prêt |
| Actif placé non prêté absent, ou sans identifiant `RFID_UHF` actif | ANOMALY `EXPECTED_ASSET_NOT_OBSERVED` à `expiresAt` |
| Tag d’un actif en prêt ouvert, y compris l’actif placé lui-même s’il est prêté | ANOMALY `ASSET_PRESENT_WITH_ACTIVE_LOAN` |
| Tout autre tag étranger ou inconnu | ANOMALY `UNEXPECTED_ASSET_OBSERVED` |

Un rejet sûr du hub termine aussitôt l’opération en `FAILED` (`COMMAND_REJECTED_<raison>`), comme pour un retrait.

Ces règles ne s’étendent ni à un message simplement manquant ni aux états antérieurs à l’interaction. Une porte refermée dont aucun scan concluant n’arrive avant `expiresAt` reste une exécution impossible à déterminer : `ANOMALY` avec `DEVICE_OFFLINE_DURING_OPERATION`. Le détail des conditions est en `06` §10.3.

### 5.5 Expiration

Avant autorisation, `LockerOperation.expiresAt` est nul : le défi possède sa propre échéance, au plus 60 secondes après création (ADR-009 accepté), bornée par la fermeture et par `reservedUntil` pour un retrait. À l’autorisation seulement, `expiresAt` est fixé à `authorizedAt + 120 secondes`. La livraison MQTT, un nouvel essai ou un doublon ne prolongent aucun délai.

Le délai ne suffit pas à choisir entre EXPIRED et ANOMALY :

| Situation au moment du délai | Résultat |
|---|---|
| Commande jamais envoyée | EXPIRED |
| Rejet explicite et aucune ouverture | FAILED |
| Porte connue fermée pendant toute l’opération | EXPIRED |
| Porte ouverte au moins une fois | ANOMALY |
| Device devenu hors ligne après l’envoi | ANOMALY |
| État physique impossible à déterminer | ANOMALY |

La sécurité dépend donc de la preuve disponible, pas uniquement du chronomètre.

Une opération `MANAGER_OPEN` n’a jamais de défi : son `expiresAt` est fixé à la création, et la certitude d’une porte restée fermée se juge sur l’état du casier, de la cellule et de la porte dans le démarrage ciblé par la commande, sans recours à un défi (`06` §10.3.1).

### 5.6 Traitement des événements

- Un événement portant un autre operationId ne fait pas avancer l’opération.
- Un message dupliqué ne reproduit aucune transition.
- Un événement correspondant à un état déjà dépassé est conservé comme preuve technique, puis ignoré pour la transition.
- Un événement futur impossible ne fait pas sauter plusieurs états sans validation de chaque preuve.
- Plusieurs observations RFID peuvent être accumulées dans OBSERVATION_RECEIVED sans changer le statut à chaque lecture.
- Une fois terminale, l’opération ne change plus d’état.

---


### 5.7 Machine du défi local

```mermaid
stateDiagram-v2
    direction TB
    [*] --> PENDING
    PENDING --> CONSUMED : QR valide et autorisation atomique
    PENDING --> EXPIRED : échéance atteinte
    PENDING --> INVALIDATED : annulation ou refus définitif
    CONSUMED --> [*]
    EXPIRED --> [*]
    INVALIDATED --> [*]
```

L’accusé `ACCESS_CHALLENGE_DISPLAYED` renseigne `displayedAt` sans faire évoluer la `LockerOperation`. Il est distinct de `COMMAND_ACKNOWLEDGED`, réservé à la serrure. Les terminaux du défi sont irréversibles.

Une préparation RETURN maintient le prêt `ACTIVE`; seul `AWAITING_LOCAL_PROOF → AUTHORIZED` peut le passer à `RETURN_PENDING`. Un prêt déjà en récupération conserve `RETURN_PENDING`. Si la réservation expire pendant l’attente QR, les deux expirent atomiquement; cette attente ne justifie aucun report de réservation. L’annulation avant autorisation invalide le défi et termine l’opération sans ouvrir.

## 6. Machine à états de Anomaly

### 6.1 Vue

```mermaid
stateDiagram-v2
    direction TB
    [*] --> OPEN : incohérence détectée
    OPEN --> ACKNOWLEDGED : administrateur informé
    OPEN --> RESOLVED : preuve physique cohérente
    ACKNOWLEDGED --> RESOLVED : preuve physique cohérente
    RESOLVED --> [*]
```

### 6.2 Définition des états

| État | Signification | Action humaine permise |
|---|---|---|
| OPEN | L’incohérence est active et non reconnue | Consulter, investiguer et commencer la correction |
| ACKNOWLEDGED | Un administrateur a reconnu le problème | Ajouter une note et effectuer la correction physique |
| RESOLVED | Le backend possède une preuve cohérente de correction | Consulter l’historique uniquement |

### 6.3 Transitions

| Source | Événement | Garde | Cible | Effets |
|---|---|---|---|---|
| Création | Incohérence détectée | Type, cible et détails connus | OPEN | Enregistrer detectedAt et AuditEvent |
| OPEN | Accusé administratif | Administrateur authentifié | ACKNOWLEDGED | Conserver l’auteur, la date et la note |
| OPEN ou ACKNOWLEDGED | Nouvelle preuve physique | Observation cohérente avec l’état attendu | RESOLVED | Lier resolutionEvidenceObservationId et resolvedAt |

### 6.4 Règles

- L’administrateur ne peut jamais sélectionner RESOLVED.
- ACKNOWLEDGED n’affirme pas que le problème est corrigé.
- Une anomalie peut être résolue automatiquement avant d’être reconnue si une preuve physique suffisante arrive.
- Une anomalie RESOLVED n’est pas rouverte.
- Une récidive crée une nouvelle Anomaly liée aux nouvelles preuves.
- Si l’anomalie concerne un Loan RETURN_PENDING, sa résolution applique aussi la règle de récupération définie à la section 4.6.

---

## 7. Synchronisation entre les machines

Les états ne sont pas modifiés indépendamment lorsqu’une même décision concerne plusieurs agrégats.

| Situation | Reservation | LockerOperation | Loan | Anomaly |
|---|---|---|---|---|
| Réservation acceptée | ACTIVE | — | — | — |
| CHECKOUT autorisé | ACTIVE | AUTHORIZED | — | — |
| CHECKOUT confirmé | FULFILLED | CONFIRMED | Créé ACTIVE | — |
| CHECKOUT échoué sans interaction | ACTIVE ou EXPIRED selon l’heure | FAILED ou EXPIRED | — | — |
| CHECKOUT physiquement incertain | Maintenue pour bloquer la concurrence | ANOMALY | Non créé tant que le retrait n’est pas prouvé | OPEN |
| Préparation CHECKOUT | ACTIVE | AWAITING_LOCAL_PROOF | Aucun prêt | — |
| Préparation RETURN | FULFILLED | AWAITING_LOCAL_PROOF | ACTIVE, ou RETURN_PENDING en récupération | — |
| RETURN autorisé après QR | FULFILLED | AUTHORIZED | RETURN_PENDING | — |
| RETURN échoué avant ouverture, état sûr | FULFILLED | FAILED ou EXPIRED | ACTIVE | — |
| RETURN physiquement incertain | FULFILLED | ANOMALY | RETURN_PENDING | OPEN |
| Nouvelle tentative RETURN confirmée | FULFILLED | CONFIRMED | COMPLETED | RESOLVED si la preuve corrige l’anomalie |

Lorsqu’un CHECKOUT devient physiquement incertain, le workflow ne fabrique pas un prêt à partir d’une supposition. L’actif doit être replacé dans sa cellule et l’anomalie résolue avant une nouvelle tentative. La réservation redevient utilisable si sa fenêtre reste ouverte; sinon elle passe à EXPIRED.

### 7.1 Transaction de retrait confirmé

Une seule transaction :

1. verrouille l’opération, la réservation et l’actif;
2. vérifie que l’événement n’a pas déjà été traité;
3. passe LockerOperation à CONFIRMED;
4. passe Reservation à FULFILLED;
5. crée Loan en ACTIVE;
6. ajoute les AuditEvent;
7. valide l’ensemble ou effectue un rollback complet.

### 7.2 Transaction de retour confirmé

Une seule transaction :

1. verrouille l’opération, le prêt et l’actif;
2. vérifie la séquence physique;
3. passe LockerOperation à CONFIRMED;
4. passe Loan à COMPLETED;
5. renseigne returnedAt et returnOperationId;
6. résout les anomalies corrigées par cette preuve;
7. ajoute les AuditEvent;
8. valide l’ensemble ou effectue un rollback complet.

---

## 8. Temps et événements automatiques

| Élément | Délai ou fréquence | Effet |
|---|---:|---|
| Reservation.reservedUntil | Choisi par le technicien dans la plage ouverte | EXPIRED uniquement si aucun CHECKOUT actif ou incertain |
| LocalAccessChallenge.expiresAt | Au plus 60 secondes après création, bornées par horaire et réservation | Défi et opération EXPIRED avant toute commande |
| LockerOperation.expiresAt | 120 secondes après authorizedAt | EXPIRED si la situation est sûre; ANOMALY si elle est incertaine |
| Loan.dueAt | Copié depuis Reservation.reservedUntil | overdue devient vrai; aucun changement de statut |
| DeviceHeartbeat | Toutes les 10 secondes | Met à jour lastSeenAt et, s’il est valide, le heartbeat de référence (doc 10 §15.3) |
| Locker OFFLINE | Après 30 secondes sans heartbeat valide, ou dès l’OFFLINE de la connexion du heartbeat de référence (doc 10 §15.3) | Bloque une nouvelle ouverture et peut créer une anomalie pendant une opération |

Les transitions liées au temps peuvent être évaluées par une tâche planifiée et de nouveau lors de chaque commande sensible. Cette double vérification évite de dépendre exclusivement du scheduler.

---

## 9. Concurrence et transitions interdites

### 9.1 Protection de concurrence

- La création d’une réservation verrouille ou contraint l’actif et le technicien.
- La confirmation d’un CHECKOUT verrouille la réservation, l’actif et l’opération.
- La confirmation d’un RETURN verrouille le prêt, l’actif et l’opération.
- Une contrainte PostgreSQL protège l’unicité des réservations et prêts actifs.
- Le backend vérifie l’état attendu dans la même transaction que la mise à jour.

### 9.2 Exemples de transitions interdites

| Tentative | Résultat |
|---|---|
| CANCELLED vers ACTIVE | Refusée; créer une nouvelle réservation |
| EXPIRED vers FULFILLED | Refusée |
| FULFILLED vers CANCELLED | Refusée |
| COMPLETED vers RETURN_PENDING | Refusée |
| FAILED vers COMMAND_SENT | Refusée; créer une nouvelle opération |
| EXPIRED vers AUTHORIZED | Refusée; créer une nouvelle opération |
| ANOMALY vers CONFIRMED | Refusée; résoudre puis utiliser une nouvelle opération si nécessaire |
| RESOLVED vers OPEN | Refusée; créer une nouvelle anomalie |
| MANAGER_OPEN vers AWAITING_LOCAL_PROOF | Refusée; une ouverture Manager n’a pas de défi |
| MANAGER_OPEN CONFIRMED ou ANOMALY vers un changement de prêt ou de réservation | Refusée; une ouverture Manager ne change jamais la possession |
| MANAGER_OPEN créée pendant une autre opération non terminale du locker | Refusée (`409 LOCKER_OPERATION_IN_PROGRESS`); aucune opération en cours n’est interrompue |

---

## 10. Audit obligatoire des transitions

Chaque transition déterminante produit un AuditEvent contenant au minimum :

- l’ancien état;
- le nouvel état;
- l’événement déclencheur;
- l’acteur humain ou système;
- l’identifiant de l’objet;
- operationId lorsqu’il existe;
- l’horodatage;
- la décision ou le motif du refus;
- les identifiants des preuves physiques utilisées.

Les payloads MQTT bruts demeurent dans InboundDeviceMessage. L’AuditEvent explique la décision métier; il ne duplique pas inutilement le message technique.

Une demande `MANAGER_OPEN` qui atteint le service est auditée qu’elle soit acceptée ou refusée, avec le Manager, le locker, la cellule, le motif et le code de refus éventuel (`06` §6.7). Le mot de passe n’est jamais journalisé.

---

## 11. Cas minimaux à tester

- Une réservation distante ne crée aucune opération ni commande de serrure.
- La préparation crée seulement un défi; le prêt reste inchangé.
- Un défi expiré, rejoué, non affiché, d’un autre compte ou d’une autre opération ne permet aucune ouverture.
- Deux validations simultanées créent exactement une commande.
- Une nouvelle session du hub invalide l’ancien défi.
- L’expiration d’une réservation en attente QR n’est pas différée.


| Machine | Cas attendu |
|---|---|
| Reservation | Création valide |
| Reservation | Refus si actif non READY |
| Reservation | Refus d’une deuxième réservation active par actif |
| Reservation | Refus d’une deuxième réservation active par technicien |
| Reservation | Annulation |
| Reservation | Expiration sans retrait |
| Reservation | Expiration différée pendant un CHECKOUT autorisé |
| Loan | Création uniquement après CHECKOUT confirmé |
| Loan | overdue sans changement de statut |
| Loan | Retour confirmé |
| Loan | Échec avant ouverture ramenant le prêt à ACTIVE |
| Loan | Incertitude après ouverture maintenant RETURN_PENDING |
| Loan | Résolution sans dépôt ramenant le prêt à ACTIVE |
| Loan | Nouvelle tentative RETURN confirmée après anomalie |
| LockerOperation | Parcours nominal complet |
| LockerOperation | Commande explicitement rejetée |
| LockerOperation | Expiration sûre avant ouverture |
| LockerOperation | Perte du device après envoi |
| LockerOperation | Porte non fermée avant expiration |
| LockerOperation | Tag attendu absent ou mauvais tag |
| LockerOperation | CHECKOUT incertain exigeant la remise en cellule avant une nouvelle tentative |
| LockerOperation | Message MQTT dupliqué |
| LockerOperation | Événement avec mauvais operationId |
| Anomaly | Accusé sans résolution |
| Anomaly | Refus d’une résolution manuelle |
| Anomaly | Résolution automatique avec preuve cohérente |

---

## 12. Décisions intégrées

| Décision | Application dans les machines |
|---|---|
| Une réservation ACTIVE par technicien | Garde de création de Reservation |
| Durée personnalisée dans les heures d’ouverture | Garde ACTIVE et transition EXPIRED |
| Opération de 120 secondes | Calcul de LockerOperation.expiresAt |
| COMMAND_ACKNOWLEDGED distinct | État obligatoire avant DOOR_OPENED |
| RFID local combiné à la porte | Garde de CONFIRMED |
| Message MQTT idempotent | Une seule transition par deviceId + messageId |
| Retour échoué avant ouverture | Loan revient à ACTIVE si l’état physique est sûrement inchangé |
| Retour après ouverture ou incertain | Loan reste RETURN_PENDING et une Anomaly est créée |
| Retard du prêt | Propriété dérivée, pas un nouvel état |
| Résolution d’anomalie | Preuve physique obligatoire; aucune résolution administrative forcée |

---

## 13. Limites du document

Ce document ne définit pas :

- les classes Java ou annotations JPA;
- les contraintes et index SQL exacts;
- les routes REST;
- les payloads MQTT détaillés;
- les mécanismes de rafraîchissement des interfaces;
- le câblage du hub et des cellules;
- la durée RFID finale après le POC.

Toute implémentation doit cependant respecter les états, gardes, effets atomiques et transitions interdites décrits ici.
