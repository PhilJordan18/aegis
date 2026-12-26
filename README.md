# Aegis

> **Ready assets. Ready teams.**

Aegis est un prototype de **plateforme de disponibilité opérationnelle et de chaîne de possession pour des équipements critiques partagés**. Il relie une application iOS, une administration Web et un casier connecté pour vérifier qu’un équipement est présent, disponible, conforme et autorisé avant son retrait.

Le marché de référence est celui des équipes de maintenance, d’inspection et de services techniques. Le laboratoire du Cégep de Sorel-Tracy constitue le terrain de validation.

| Repère | Situation au 25 décembre 2026 |
|---|---|
| Cours | 420-5X7-SO — Écosystème connecté, automne 2026 |
| Équipe | Philippe Jordan Monfouayi Mba et Yoël Jimmy Razafindretsa |
| Prototype construit | Un hub avec écran et **une** cellule, A1, en contreplaqué; présenté le 17 décembre 2026 |
| Casier cible | **Vitrine** : modules identiques à porte vitrée sur rail mural ([ADR-022](docs/adr/ADR-022-casier-vitrine.md)); conception, non construit |
| Coûts | [Nomenclature](docs/research/nomenclature-materielle-candidate.md) : pièces du prototype et estimation de Vitrine |

Ce prototype académique vise une démonstration répétable. Les performances, la fiabilité industrielle et les bénéfices commerciaux ne sont pas présentés comme déjà démontrés.

## La valeur démontrée

Un inventaire peut déclarer un outil disponible alors qu’il est emprunté, absent, endommagé, non calibré ou inaccessible à son demandeur. Aegis évalue sa **readiness pour un utilisateur donné** : `READY`, `BLOCKED` ou `UNKNOWN`, avec une raison explicite.

Le scénario de référence utilise deux équipements comparables : A1 est présent, disponible et conforme; A2 est présent mais sa calibration a expiré. Pour un technicien autorisé, A1 peut être réservé et A2 est bloqué avec la raison `CALIBRATION_EXPIRED`.

## Parcours de retrait et de retour

1. Le technicien se connecte sur iOS et consulte les actifs de son institution, avec leur readiness personnelle et leurs éventuels blocages.
2. Il réserve A1 jusqu’à une heure choisie dans la plage d’exploitation définie par l’administrateur. **La réservation, même distante, n’ouvre aucune porte.**
3. Il prépare son retrait. Le backend fait afficher sur le hub un QR temporaire lié à cette opération et à son compte.
4. Le technicien scanne ce QR. Le backend revérifie les droits, la réservation et les conditions actuelles, puis autorise une commande pour A1 uniquement.
5. Après l’accusé de commande, l’ouverture, le retrait et la fermeture, les observations physiques permettent au backend de créer le prêt.
6. Au retour, un nouveau parcours avec QR puis confirmation physique permet de terminer le prêt. La readiness est recalculée.

```mermaid
sequenceDiagram
    participant M as Mobile iOS
    participant A as API Spring
    participant H as Hub avec écran
    participant C as Cellule A1
    M->>A: Réserver puis préparer le retrait
    A->>H: Afficher le défi via MQTT
    H-->>A: Affichage confirmé
    H-->>M: QR lu par la caméra
    M->>A: Soumettre le défi via HTTPS
    A->>A: Revérifier et autoriser une fois
    A->>H: Commande ciblée via MQTT
    H->>C: Déverrouiller A1
    C-->>H: Accusé, porte et observations
    H-->>A: Événements corrélés via MQTT
    A->>A: Confirmer le retrait et créer le prêt
    M->>A: Lire le résultat
    A-->>M: Prêt actif
    A->>H: Afficher le résultat
```

Le broker relaie les échanges MQTT du diagramme. Le QR est lu optiquement : le téléphone ne se connecte pas au hub. Un code relayé par photo ou vidéo reste une limite de ce contrôle; il ne constitue pas une garantie absolue de présence physique. Le QR autorise l’accès, tandis que les capteurs confirment le mouvement de l’actif.

## Architecture

```mermaid
flowchart TB
    IOS["Aegis Mobile — SwiftUI"] -->|HTTPS| API["Aegis Control — Spring Boot"]
    WEB["Aegis Manager — React"] -->|HTTPS| API
    API <--> DB[("PostgreSQL privé")]
    API <-->|MQTT sécurisé| MQTT["Broker MQTT"]
    MQTT <-->|Commandes et événements| HUB["Hub ESP32 avec écran"]
    HUB <-->|Liaison dédiée| A1["Cellule A1"]
    HUB <-->|Liaison dédiée| A2["Cellule A2"]
```

| Composante | Responsabilité |
|---|---|
| Mobile — SwiftUI | Authentification, catalogue, réservation, scan QR, suivi du retrait et du retour |
| Web — React/TypeScript | Catalogue, règles de conformité, horaires, supervision et audit |
| API — Java/Spring Boot | Seule autorité métier; monolithe modulaire, transactions et autorisations |
| PostgreSQL/Flyway | Historique, contraintes d’intégrité, migrations, déduplication et outbox |
| MQTT | Échanges authentifiés entre le backend et le hub; canaux distincts pour commandes, événements et statuts |
| Hub et cellules — ESP32/firmware | Affichage, exécution ciblée, acquisition des capteurs et remontée d’observations |

Les clients communiquent uniquement avec l’API. PostgreSQL reste privé. Le hub et les cellules exécutent les commandes autorisées; ils ne créent ni réservation ni prêt et n’accordent aucun droit métier.

## Casier

![Casier Vitrine : A1, hub avec écran et A2](docs/diagrams/architecture-physique/vitrine/vitrine-rangee-3.png)

**Vitrine est la seule conception cible du casier.** Elle n’est pas construite.

- Le hub et les cellules sont le même module de 300 × 340 × 260 mm. **Le hub est aussi un casier**; sa porte porte l’écran de 5 po.
- Portes en verre trempé fumé, corps en aluminium anodisé, barre lumineuse d’état à l’intérieur.
- Les modules s’accrochent à un rail mural alimenté. Chaque emplacement garde sa propre liaison RS-485 vers le hub (étoile de l’ADR-002).
- Un lecteur RFID UHF par module; l’état de la porte vient du contact de la serrure.

**Le prototype réel est différent** : boîtier en contreplaqué, une seule cellule pilotée directement par le hub, écran de 3,2 po en I2C. Les résultats mesurés viennent de lui, jamais de Vitrine.

| Besoin | Source |
|---|---|
| Prototype et cible, interfaces, essais | [Architecture physique](docs/cahier-conception/12-architecture-physique.md) |
| Vues, cotes et modèle 3D | [Casier Vitrine](docs/diagrams/architecture-physique/architecture-physique.md) |
| Pièces et prix | [Nomenclature](docs/research/nomenclature-materielle-candidate.md) |
| Câblage du prototype | [README du firmware](firmware/locker-controller/README.md) |

La scène 3D de la page d’accueil Web montre encore l’ancien habillage gris du module, aux mêmes dimensions; elle n’est pas une référence de conception.

## Invariants du P0

- Une seule réservation active par technicien et par actif; sa fin reste dans les heures d’exploitation.
- La réservation du demandeur est prise en compte lors du retrait : elle ne bloque pas son propre titulaire.
- Une réservation ou un défi QR ne commande jamais, à lui seul, l’ouverture.
- Une commande expirée, rejouée ou destinée à une autre cellule n’est pas exécutée une seconde fois.
- Le délai physique de 120 secondes commence après autorisation locale; les essais ne le prolongent pas.
- Un prêt commence et se termine uniquement après des observations physiques cohérentes, incluant la fermeture de porte.
- Dépasser `Loan.dueAt` indique un retard et **ne rend jamais l’actif réservable**.
- Le retour d’un actif emprunté n’exige pas qu’il soit `READY` : un actif endommagé ou non calibré doit pouvoir revenir par le parcours autorisé.
- Une anomalie ne peut pas être résolue administrativement sans correction vérifiable de la situation.

## Périmètre et critères de réussite

| P0 | P1 après le parcours complet | P2 / hors engagement de la session |
|---|---|---|
| Identité, catalogue, readiness et horaires | Workflow de maintenance | Kits et interventions |
| Réservation, QR local, retrait et retour | Notifications et statistiques simples | Multi-site et intégrations ERP/CMMS |
| Deux cellules, écran minimal et capteurs | Interfaces enrichies | AI Vision et recommandations |
| Audit, anomalies, idempotence et simulateur | Historique mobile enrichi | Application Android |

La cible finale est **10 retraits et 10 retours consécutifs**, sans intervention manuelle dans PostgreSQL et sans double effet lors du rejeu d’un message. Les refus, expirations, anomalies et redémarrages doivent aussi être démontrés. Les exigences complètes figurent dans le [scope](docs/cahier-conception/02-scope.md).

## Organisation du dépôt et du travail

| Emplacement | Contenu |
|---|---|
| `apps/admin-web/` | Administration React |
| `apps/ios/` | Application SwiftUI |
| `services/api/` | API Spring Boot et migrations Flyway |
| `firmware/locker-controller/` | Firmware du hub |
| `firmware/cell-controller/` | Firmware d’une cellule reliée en RS-485 |
| `firmware/display-node/` | Firmware de l’écran du prototype |
| `tools/hub-simulator/` | Simulateur MQTT du hub (Node/TypeScript) pour développer et tester sans le locker |
| `infra/docker/`, `infra/mqtt/` | Environnement reproductible et broker ([TLS, identités des hubs et ACL](infra/mqtt/README.md)) |
| `docs/cahier-conception/` | Documents 02–15 ci-dessous |
| `docs/architecture/`, `docs/diagrams/`, `docs/research/` | Dessins, sources des diagrammes et résultats de POC |
| `docs/journal/`, `docs/meetings/` | Travail réellement effectué et décisions de réunion |
| `AGENTS.md`, `.claude/`, `.codex/`, `.agents/skills/` | Configuration partagée de l’assistance au développement |

Philippe porte principalement le logiciel; Jimmy porte principalement le matériel. La capacité garantie de référence est de **11 h/semaine pour Philippe** et **7 h/semaine pour Jimmy**, dont 7 h communes à l’école. La répartition précise du firmware reste à confirmer; le [plan d’exécution](docs/cahier-conception/14-plan-iterations-semaines-4-a-15.md) expose l’hypothèse et la charge de chaque personne.

Xcode est installé sur le Mac de Philippe depuis octobre 2026 : les compilations et les tests iOS en simulateur s’y font, sans attendre les séances à l’école ([ADR-012](docs/adr/ADR-012-developpement-ios-mac-local.md)). Les essais sur un iPhone réel restent à organiser. Les quatre heures hors cours de Philippe servent prioritairement au backend, au Web, au simulateur, à l’iOS, aux tests et à la documentation.

Le backlog opérationnel est suivi dans les [issues GitHub](https://github.com/PhilJordan18/aegis/issues) et sur le tableau [Aegis P0](https://github.com/users/PhilJordan18/projects/2), en anglais. Le document 11 conserve la carte des parcours et les références stables des stories; chaque issue reprend ces identifiants, son responsable, son jalon et ses dépendances. GitHub conserve aussi le code, les revues et l’historique des documents. Le travail passe par une branche par issue, une intégration sur `dev` et une livraison vers `main` validée par un humain, selon le [guide de contribution](CONTRIBUTING.md). Claude Code et Codex assistent ces tâches; les deux membres gardent la responsabilité des décisions et des validations.

Le [guide de travail avec les agents et les skills](docs/ai/agentic-workflow.md) explique la séparation entre instructions, skills, sous-agents et outils, ainsi que la stratégie de contexte commune à Claude Code et Codex.

Le travail avance par petites tranches intégrées, avec une tâche d’exécution active par personne, une revue croisée et des preuves de fonctionnement. Chaque composant documentera ses commandes de lancement seulement après vérification réelle.

L'API, l'administration Web, l'application iOS et les firmwares existent. Le [guide local de l'API](services/api/README.md) explique comment démarrer PostgreSQL, Mosquitto et l'API; l'état livré au 17 décembre est décrit au [cahier de conception](docs/cahier-conception/15-cahier-de-conception.md).

## Documentation de référence

Le scope fixe les engagements. Les autres documents le détaillent; une modification structurante passe par une décision explicite. Les variantes encore proposées sont signalées dans le registre des ADRs.

| Document | Contenu |
|---|---|
| [02 — Scope](docs/cahier-conception/02-scope.md) | P0, limites, exigences et acceptation |
| [03 — Dictionnaire](docs/cahier-conception/03-dictionnaire-de-donnees.md) | Vocabulaire, données et règles métier |
| [04 — Modèle logique](docs/cahier-conception/04-modele-de-donnees-logique.md) | Entités, responsabilités et relations |
| [05 — Machines à états](docs/cahier-conception/05-machines-a-etats.md) | Réservations, prêts, opérations et anomalies |
| [06 — Algorithmes](docs/cahier-conception/06-algorithmes-et-flux-fonctionnels.md) | Décisions et parcours fonctionnels |
| [07 — Flux de données](docs/cahier-conception/07-flux-de-donnees.md) | Échanges entre acteurs, traitements et stockages |
| [08 — PostgreSQL](docs/cahier-conception/08-modele-physique-postgresql.md) | Tables, contraintes, index et transactions |
| [09 — REST](docs/cahier-conception/09-contrats-rest.md) | Routes, payloads, erreurs et idempotence HTTP |
| [10 — MQTT](docs/cahier-conception/10-contrats-mqtt.md) | Topics, messages, sécurité et comportement du hub |
| [11 — Story Map et backlog](docs/cahier-conception/11-user-story-map-p0.md) | Parcours, stories et premiers tickets à saisir |
| [12 — Architecture physique](docs/cahier-conception/12-architecture-physique.md) | Prototype construit, casier cible Vitrine, interfaces et essais |
| [13 — Décisions d’architecture](docs/cahier-conception/13-registre-adrs-proposes.md) | ADRs, décisions actées et arbitrages restants |
| [14 — Plan d’exécution](docs/cahier-conception/14-plan-iterations-semaines-4-a-15.md) | Capacité par personne, cycles et jalons |
| [15 — Cahier de conception](docs/cahier-conception/15-cahier-de-conception.md) | Version finale remise le 17 décembre 2026; ne plus modifier son contenu |
