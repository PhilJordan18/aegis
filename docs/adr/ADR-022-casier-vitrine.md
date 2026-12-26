# ADR-022 — Casier « Vitrine » : modules identiques vitrés sur rail mural

**Statut :** ACCEPTED — décision de Jimmy, consignée à sa demande le 25 décembre 2026 (confirmation de Philippe non consignée)  
**Date de consignation :** 25 décembre 2026  
**Décideur :** Yoël Jimmy Razafindretsa, responsable de la mécanique et du matériel  
**Périmètre :** forme, matériaux et montage du casier cible. Aucun contrat REST ou MQTT, aucune migration, aucun invariant métier et aucun micrologiciel ne change.  
**Issue :** [#56](https://github.com/PhilJordan18/aegis/issues/56)

## Contexte

Le prototype présenté le 17 décembre 2026 est un boîtier en contreplaqué à une
cellule. Le dépôt décrivait en plus un modèle d’intention de septembre (boîtiers
blancs, connecteurs M12, écran sur une porte de service), des motifs
d’assemblage exploratoires et une nomenclature candidate. Ces descriptions se
contredisaient. Quatre styles de casier mural ont été comparés en décembre :
Vitrine, Monolith, Clinical et Field.

## Décision

**Vitrine est la seule conception cible du casier.** La référence visuelle est
[`vitrine.html`](../diagrams/architecture-physique/vitrine/vitrine.html).

1. **Un seul module.** Le hub et les cellules ont le même corps : 300 × 340 × 260 mm
   (L × H × P). **Le hub est aussi un casier** : il range un outil, et sa porte
   porte en plus l’écran.
2. **Porte vitrée** de 8 mm d’épaisseur hors tout, en applique, charnière à
   gauche. L’outil reste visible porte fermée.
3. **Matériaux de référence :** corps en aluminium de 2 mm microbillé et anodisé
   clair; verre trempé fumé de 6 mm à bordure noire sérigraphiée.
4. **Écran de 5 po en portrait** (environ 68 × 112 mm), collé derrière le verre de
   la porte du hub, en haut à gauche.
5. **Barre lumineuse intérieure** par module, qui éclaire l’outil et indique
   l’état technique du compartiment.
6. **Rail mural** en aluminium de 40 × 14 mm, caché derrière les modules, qui les
   porte et les alimente. Chaque emplacement a **son propre bloc de contacts et sa
   propre liaison vers le hub** : l’étoile et les segments RS-485 indépendants de
   l’ADR-002 sont conservés.
7. **Un lecteur UHF par module**, hub compris. Aucun lecteur partagé.
8. **Pas de capteur de porte séparé** : la serrure doit fournir son propre contact
   d’état, comme le loquet du prototype depuis le 25 novembre 2026. Une serrure sans
   contact d’état est exclue.
9. **Cartes électroniques propres à Aegis** pour la série (une carte hub, une carte
   cellule), avec un module RFID déjà certifié et non une puce radio sur la carte.

## Ce qui est remplacé

| Élément antérieur | Portée remplacée |
|---|---|
| Doc 12 v2.0 §1, §4, §8, §11 et scope §17.5.2 | Connecteurs M12 ou RJ45 entre modules : remplacés dans la cible par les contacts du rail. Le RJ45 reste celui du banc |
| ADR-002 | Seule la formulation « câble dédié » : dans la cible, la liaison dédiée passe par le rail. Topologie, indépendance des segments et exigences de qualification inchangées |
| Rendus et modèle 3D de septembre, motifs d’assemblage | Retirés; les figures citées par le cahier remis restent dans `docs/cahier-conception/figures/conception-septembre/` |

L’ADR-019 (écran CYD en I2C) reste en vigueur pour le prototype construit. Le
raccordement de l’écran de 5 po à la carte hub cible demandera son propre ADR.

## Alternatives écartées

| Option | Raison |
|---|---|
| Monolith, Clinical, Field | Moins de visibilité sur l’outil; Vitrine retenue par Jimmy |
| Hub plus étroit, sans compartiment | Contraire à la modularité : tous les modules sont identiques |
| Un lecteur RFID à plusieurs ports dans le hub | Moins cher, mais refusé : chaque module garde son lecteur |

## Conséquences et points ouverts

- Vitrine **n’est pas construit**. Dimensions et matériaux sont des choix de
  conception; rien n’est qualifié mécaniquement ou électriquement.
- L’aluminium et l’outil métallique peuvent perturber l’UHF, et deux modules voisins
  sont à 3 mm l’un de l’autre : la localisation par module reste à prouver (POC-01).
- Le rail exige une protection par départ, un détrompage et une décision sur le
  branchement à chaud, non déclaré supporté.
- Le secours manuel de la serrure doit rester accessible porte fermée; son
  emplacement n’est pas dessiné.
- Le code métier du compartiment du hub n’est pas fixé. Le modèle 3D l’étiquette
  « HUB » à titre d’illustration; chaque compartiment garde un code unique du backend.
- Une version économique (porte en polycarbonate, corps verni, pivots) est chiffrée
  dans la [nomenclature](../research/nomenclature-materielle-candidate.md). L’adopter
  demande un nouvel ADR.
- Aucun achat n’est approuvé (ADR-011).

## Validation

Avant fabrication : plans cotés, devis réels, essai UHF dans un module en aluminium
avec un module voisin, serrure caractérisée (POC-03), alimentation mesurée par
départ (POC-02) et lisibilité du QR derrière le verre fumé (POC-04).
