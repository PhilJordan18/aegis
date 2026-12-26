# Aegis — Architecture physique et interfaces

**Cours :** 420-5X7-SO — Écosystème connecté  
**Équipe :** Philippe Jordan Monfouayi Mba et Yoël Jimmy Razafindretsa  
**Date de révision :** 25 décembre 2026  
**Version :** 3.0 — prototype construit et casier cible Vitrine; remplace la version 2.0 du 18 septembre  
**Statut :** prototype présenté le 17 décembre; Vitrine retenu par l’ADR-022, non construit  
**Références :** [scope](02-scope.md), [contrat MQTT](10-contrats-mqtt.md), [ADR-002](../adr/ADR-002-etoile-rs485.md), [ADR-019](../adr/ADR-019-ecran-hub-noeud-cyd-i2c.md), [ADR-022](../adr/ADR-022-casier-vitrine.md).

## 1. Deux objets à ne pas confondre

| | Prototype construit | Casier cible **Vitrine** |
|---|---|---|
| État | Présenté le 17 décembre 2026 | Conception retenue, **non construite** |
| Contenu | Un hub et une cellule, A1 | Modules identiques; référence : hub entre A1 et A2 |
| Boîtier | Contreplaqué | Aluminium anodisé, portes en verre fumé |
| Hub | Électronique et écran | **Aussi un casier** : même module, avec un compartiment |
| Écran | 3,2 po, nœud CYD en I2C (ADR-019) | 5 po en portrait, derrière le verre de la porte du hub |
| Liaison hub–cellule | A1 pilotée directement par le hub | RS-485 dédié par emplacement, par les contacts du rail |
| État de la porte | Contact d’état du loquet | Contact d’état de la serrure |

Toute nouvelle conception mécanique ou électronique part de **Vitrine**. Le
prototype reste la seule source de résultats mesurés.

### 1.1 Décisions et points ouverts

| Sujet | Décision | État |
|---|---|---|
| Forme, matériaux, montage | Vitrine, modules identiques de 300 × 340 × 260 mm | ADR-022 |
| Topologie | Étoile : une liaison dédiée par cellule, aucun passage par une autre | ADR-002 |
| Transport local | Un segment RS-485 indépendant par liaison | ADR-002; un segment qualifié sur banc |
| Protocole local | Trame Aegis en ASCII avec CRC-16, à 115 200 bauds; **ce n’est pas du Modbus** | En place dans le firmware |
| Connectique | Banc : borniers RJ45 et Cat6. Cible : contacts du rail | Contacts à choisir et à qualifier |
| Porte | Pas de capteur séparé; contact d’état de la serrure | Décision du 25 novembre 2026, reprise par l’ADR-022 |
| Détection | Un lecteur UHF par module | ADR-003 encore proposé; à prouver dans l’aluminium |

### 1.2 Responsabilités

Jimmy porte la mécanique, les composants, l’alimentation, le câblage et les
mesures. Philippe porte l’API, les contrats et le simulateur.

## 2. Blocs et responsabilités

| Bloc | Fonction |
|---|---|
| Backend | Autoriser, créer les défis, consommer les QR, confirmer les mouvements |
| Broker MQTT | Acheminer commandes, événements, statuts et instructions d’écran |
| Hub | Afficher le QR, exécuter les commandes, cibler une cellule, remonter les observations |
| Cellule | Serrure, voyant et lecteur RFID; ni Wi-Fi ni client MQTT |
| Actif | Tag RFID UHF unique |

Le hub ne décide jamais des droits d’ouverture.

### 2.1 Prototype construit

| Élément | Réalisation |
|---|---|
| Hub | Freenove ESP32-WROVER, firmware `locker-controller`, A1 en direct (`LOCAL_CELL 1`) |
| Écran | Freenove FNK0103, esclave I2C; hub SDA GPIO 21, SCL GPIO 22 |
| Serrure | Loquet Sutertech 12 V, module MOSFET, diode 1N5408, impulsion de 300 ms |
| État de porte | Contact du loquet sur GPIO 27 |
| Lecteur | M5Stack U107, bande 902–928 MHz |
| Alimentation | Adaptateur 19 V; bobine en PWM, environ 12 V moyens; abaisseur 5 V |

Limites : A2 n’a pas été construite, les fusibles prévus n’ont pas été installés, et
la liaison RS-485 a été qualifiée sur banc, pas dans le casier présenté. L’abandon
d’A2 et la liaison directe d’A1 n’ont pas d’ADR. Le câblage exact est dans le
[README du firmware](../../firmware/locker-controller/README.md).

### 2.2 Casier Vitrine

![Casier Vitrine : A1, hub et A2](../diagrams/architecture-physique/vitrine/vitrine-rangee-3.png)

| Élément | Spécification de conception |
|---|---|
| Module, hub et cellules | 300 × 340 × 260 mm (L × H × P); intérieur environ 296 × 336 × 250 mm |
| Corps | Aluminium de 2 mm microbillé, anodisé clair |
| Porte | Verre trempé fumé de 6 mm, bordure noire sérigraphiée; 8 mm hors tout, charnière à gauche |
| Écran du hub | 5 po en portrait, environ 68 × 112 mm, en haut à gauche |
| Voyant | Barre lumineuse intérieure : vert prêt, rouge bloqué, gris atténué vide ou en prêt |
| Montage | Rail mural alimenté de 40 × 14 mm, caché; joint de 3 mm entre modules |
| Rangée de référence | A1, hub, A2 : 906 × 340 mm |

Vues, cotes, dispositions et modèle 3D :
[architecture-physique.md](../diagrams/architecture-physique/architecture-physique.md).

## 3. Une liaison dédiée par cellule

Chaque emplacement du rail possède son propre bloc de contacts : 12 V, 0 V, RS-485 A
et B, reliés à un port du hub. Aucun tronçon de données n’est partagé entre deux
cellules. L’alimentation principale peut être commune dans le hub, mais chaque départ
est protégé séparément.

Ajouter une cellule exige un port, une interface et un budget de puissance.

## 4. Connectique

| Contexte | Connecteur |
|---|---|
| Banc RS-485 | Borniers à vis RJ45 et câble Cat6 droit |
| Casier Vitrine | Contacts du rail : nombre, courant, détrompage et référence à définir |

**Le RJ45 du banc n’est ni Ethernet ni PoE** : ne jamais le raccorder à un appareil
réseau. Le connecteur M12 étudié en septembre n’a jamais été utilisé et n’est plus
retenu. Le branchement à chaud d’un module n’est pas supporté tant qu’il n’est pas qualifié.

## 5. RS-485 dans une étoile

L’[ADR-002](../adr/ADR-002-etoile-rs485.md) retient des liaisons point à point
indépendantes. Les sorties A/B de deux ports ne sont jamais raccordées ensemble.
Terminaison et polarisation se vérifient segment par segment.

Un segment a été qualifié sur banc : 10 000 trames correctes sur 10 000 à 115 200
bauds, puis utilisé de bout en bout le 25 novembre. Ce résultat ne couvre ni le rail, ni deux segments actifs avec deux serrures.
La trame est décrite dans le
[README du firmware](../../firmware/locker-controller/README.md).

## 6. Rôle de l’écran

| Moment | Affichage |
|---|---|
| Attente | Consigne d’utiliser le mobile |
| Préparation admise | Action, compartiment concerné, QR et délai restant |
| Après validation | Consigne d’ouvrir, retirer ou déposer, puis refermer |
| Décision backend | Succès, refus, expiration ou anomalie |

Le QR est renouvelé à chaque opération, utilisable une fois et valable 60 secondes au
plus (ADR-009). Un affichage tardif ne prolonge pas ce délai. Une photo relayée du QR
reste une limite. Le QR donne l’accès; le RFID prouve le mouvement de l’actif.

Prototype : nœud d’affichage sans réseau, relié en I2C (ADR-019). Vitrine : l’écran de
5 po affiche les mêmes informations sur fond clair; sa carte et son raccordement
demanderont un ADR.

## 7. Parcours matériel et logiciel

```mermaid
sequenceDiagram
    participant M as Mobile
    participant B as Backend
    participant H as Hub
    participant C as Cellule
    M->>B: Préparer le retrait ou le retour
    B->>H: Afficher un défi temporaire via MQTT
    H-->>B: Affichage confirmé
    H-->>M: QR lu par la caméra
    M->>B: Soumettre le défi via HTTPS
    B->>B: Valider, consommer et autoriser
    B->>H: Commande de serrure via MQTT
    H->>C: Déverrouiller la cellule ciblée
    C-->>H: Accusé et état de la serrure
    C-->>H: Scan RFID stable après fermeture
    H-->>B: Observations corrélées
    B-->>M: Résultat par lecture REST
    B->>H: Résultat à afficher
```

Les 120 secondes du parcours physique commencent après l’autorisation QR. Ni un scan
QR ni un accusé de serrure ne crée ou ne termine un prêt.

## 8. Serrure et alimentation

| Élément | Exigence |
|---|---|
| Serrure | 12 V, verrouillée au repos, **contact d’état intégré**, secours manuel accessible porte fermée |
| Commande | Driver adapté et diode de roue libre; jamais directement par un GPIO |
| Actionnement | Impulsion bornée selon la fiche et les essais |
| Départ de cellule | Fusible, section et contacts dimensionnés d’après le courant mesuré |
| Alimentation cible | Bloc 12 V externe déjà certifié |
| Redémarrage | Sorties inactives; aucune impulsion |

Sans capteur de porte séparé, l’état de la porte est **déduit** du contact de la
serrure : une porte poussée sans enclenchement est vue comme ouverte, et un pêne
enclenché porte ouverte serait vu comme fermé. Le scan RFID après fermeture reste donc
nécessaire. Toute discordance physique doit être réconciliée, secours manuel compris.

## 9. Essais requis pour Vitrine

| Essai | Preuve attendue |
|---|---|
| RFID (POC-01) | Lecture du bon module dans l’aluminium, porte vitrée fermée, module voisin et tag extérieur testés |
| Rail (POC-02) | Courant, chute de tension et échauffement par contact; défaut d’un départ sans effet sur l’autre |
| Serrure (POC-03) | Courant, durée d’impulsion, contact d’état et secours manuel |
| Écran (POC-04) | QR lisible derrière le verre fumé avec l’iPhone réel |
| Ciblage | Une commande pour A1 n’actionne jamais A2, et inversement |
| Reprise | Aucun ancien défi affiché, aucune seconde impulsion sur rejeu |
| Mécanique | Charge du rail, tenue de la porte vitrée et des charnières |

Un essai non réalisé reste « non mesuré ». Aucune valeur de Vitrine n’est mesurée.

## 10. Repli

Le pilotage direct d’une cellule par le hub, utilisé dans le prototype, reste le repli
si les contrôleurs de cellule bloquent. Le repli de détection du scope (QR ou NFC,
présence ou poids) reste applicable après un POC négatif et demande un ADR.

## 11. Nomenclature

La [nomenclature matérielle](../research/nomenclature-materielle-candidate.md) sépare
les pièces du prototype et l’estimation de Vitrine. Les montants ne sont recopiés nulle
part ailleurs. Aucun achat n’est approuvé (ADR-011).

## 12. Interface entre firmware et matériel

| Fonction | Entrée ou sortie | Prototype | Changement pour Vitrine |
|---|---|---|---|
| Actionner une serrure | Cible, `commandId`, durée bornée | `locker-controller` | Commande vers `cell-controller` par le rail |
| Lire la porte | État déduit de la serrure | GPIO 27 | Même principe dans chaque module |
| Observer le RFID | Tags, fenêtre, qualité | Lecteur U107 | Lecteur à requalifier |
| Afficher un défi | Charge privée, révision, expiration, preuve d’affichage | `display-node` en I2C | Écran 5 po, raccordement à décider |
| Reprendre après coupure | Nouvelle session, sorties inactives | En place | Inchangé |

Le contrat MQTT (document 10) ne change pas.

## 13. Pièces à produire pour Vitrine

| Pièce | État |
|---|---|
| Vues, cotes et modèle 3D | Disponibles |
| Plans cotés et mises à plat de tôlerie | À faire |
| Schémas de la carte hub, de la carte cellule et du rail | À faire |
| Devis du corps, du verre et du rail | À obtenir |
| Relevés des essais du §9 | À faire |
