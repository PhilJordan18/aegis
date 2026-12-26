# Architecture physique — casier Vitrine

Conception cible du casier, retenue par
l’[ADR-022](../../adr/ADR-022-casier-vitrine.md). **Elle n’est pas construite.** Le
prototype réel est décrit au
[document 12, §2](../../cahier-conception/12-architecture-physique.md).

## Vue d’ensemble

Trois modules identiques sur un rail mural caché : A1, le hub et A2. Le hub est
aussi un casier; sa porte porte l’écran.

![Casier Vitrine : A1, hub avec écran et A2](vitrine/vitrine-rangee-3.png)

- Vert : prêt. Rouge : bloqué. Ces couleurs illustrent un état technique; la
  disponibilité d’une personne vient seulement du backend.
- Les outils représentés sont des volumes simples, sans valeur de spécification.

## Cotes

![Cotes d’une rangée de trois modules](vitrine/vitrine-cotes.png)

| Élément | Valeur |
|---|---|
| Module, hub et cellules | 300 × 340 × 260 mm (L × H × P) |
| Intérieur | environ 296 × 336 × 250 mm |
| Porte | 8 mm, en applique, charnière à gauche |
| Écran du hub | 5 po portrait, environ 68 × 112 mm |
| Joint entre modules | 3 mm |
| Rail | 40 × 14 mm; profondeur totale au mur 274 mm |
| Rangée de trois | 906 × 340 mm |

## Porte et écran

![Écran du hub derrière le verre](vitrine/vitrine-hub.png)

![Porte A1 ouverte](vitrine/vitrine-porte-ouverte.png)

## Dispositions

Le modèle propose six dispositions du même module : rangées de 3 et de 5, T,
colonne de 3, murs 3 × 2 et 3 × 3. Au-delà de deux cellules, chaque cellule ajoute
un port, une interface et un budget de puissance (ADR-002).

![Mur de neuf modules](vitrine/vitrine-mur-3x3.png)

## Liaisons dans le rail

```mermaid
flowchart LR
    PSU["Alimentation 12 V"] --> HUB["Module hub<br/>carte hub, écran 5 po<br/>serrure, lecteur UHF"]
    HUB -->|"12 V + RS-485, port 1"| R1["Contacts du rail<br/>emplacement A1"]
    HUB -->|"12 V + RS-485, port 2"| R2["Contacts du rail<br/>emplacement A2"]
    R1 --> A1["Module A1<br/>carte cellule, serrure, lecteur UHF"]
    R2 --> A2["Module A2<br/>carte cellule, serrure, lecteur UHF"]
```

Aucune ligne RS-485 n’est partagée entre A1 et A2.

## Modèle interactif

[`vitrine/vitrine.html`](vitrine/vitrine.html) s’ouvre directement dans un
navigateur (Internet requis pour charger three.js). Paramètres :

| Paramètre | Effet |
|---|---|
| `#row3`, `#row5`, `#tee`, `#column`, `#grid23`, `#grid33` | Disposition |
| `?view=front34`, `front`, `side`, `close` | Vue |
| `?open=1`, `?dims=1`, `?ui=0` | Porte A1 ouverte, cotes, panneau masqué |

## Statut

**Forme et matériaux retenus (ADR-022); fabrication, électronique, rail et
performance RFID à qualifier.**
