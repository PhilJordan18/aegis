# Aegis — Nomenclature matérielle

**Mise à jour :** 25 décembre 2026. Remplace les versions du 23 septembre, du
1er octobre et du 28 novembre, conservées dans l’historique Git; l’instantané de
septembre figure aussi à l’annexe E du cahier remis.  
**Devise :** dollars canadiens, avant taxes et livraison  
**Statut :** aucun achat n’est approuvé par cette fiche (ADR-011)

Deux listes distinctes, à ne pas mélanger : le **prototype construit** (§1) et le
**casier Vitrine**, conception cible non construite (§2).

## 1. Prototype construit (17 décembre 2026)

Un hub et une cellule, A1, en contreplaqué. Le coût total réel n’a pas été établi.

| Fonction | Pièce en place | Prix connu |
|---|---|---:|
| Hub | Freenove ESP32-WROVER ([B0CJJH2C2C](https://www.amazon.ca/dp/B0CJJH2C2C)) | 51,95 $ |
| Écran | Freenove FNK0103, 3,2 po, 240 × 320, nœud I2C (ADR-019) | non consigné |
| Lecteur RFID | M5Stack U107 (JRD-4035), bande 902–928 MHz | relevé à 112,86 $, prix payé non consigné |
| Verrou | Sutertech, loquet pivotant 12 V, contact d’état intégré, déverrouillage manuel | non consigné |
| Pilote du verrou | Module MOSFET 5–36 V, 15 A | non consigné |
| Diode de roue libre | 1N5408 | 9,10 $ les 10 |
| Alimentation | Adaptateur 19 V (bobine en PWM, environ 12 V moyens) | non consigné |
| Conversion 5 V | Abaisseur DROK, 3 A | 13,99 $ |
| Boîtier | Contreplaqué | non consigné |

Pas de capteur de porte séparé (état lu sur le loquet) et pas de fusible installé.
Le câblage exact est dans le
[README du micrologiciel](../../firmware/locker-controller/README.md#bench-wiring-local_cell-1-hub-d4d4da797498-2026-12-12).

Banc RS-485, hors du casier final : modules DKARDU à direction automatique
([B0B6B4841P](https://www.amazon.ca/dp/B0B6B4841P), 14,79 $ les 2), borniers RJ45
Poyiccot ([B07WKKVZRF](https://www.amazon.ca/dp/B07WKKVZRF), 15,59 $ les 2) et un
câble Cat6 droit. Ce RJ45 n’est ni Ethernet ni PoE.

## 2. Casier Vitrine — estimation en série

Conception de l’[ADR-022](../adr/ADR-022-casier-vitrine.md) avec cartes Aegis,
pièces achetées directement et un lecteur par module. **Ce sont des estimations du
15 décembre 2026, pas des devis.** Les totaux sont arrondis.

> **Variante chiffrée.** Les tableaux utilisent le boîtier **économique** : corps en
> aluminium verni, porte en polycarbonate fumé, pivots. Le boîtier **de référence**
> de l’ADR-022 (verre trempé sérigraphié, anodisation, charnières à verre) est estimé
> à 275 $ par module pour 10 et 137 $ pour 100, soit environ 149 $ et 66 $ de plus
> par cellule. Il n’a pas été estimé pour 1 000.

### Une cellule

| Poste | 10 | 100 | 1 000 |
|---|---:|---:|---:|
| Boîtier économique, barre lumineuse comprise | 126 $ | 71 $ | 46 $ |
| Lecteur UHF, module déjà certifié | 45 $ | 35 $ | 25 $ |
| Serrure 12 V avec contact d’état | 12 $ | 8 $ | 6 $ |
| Carte cellule assemblée | 35 $ | 15 $ | 9 $ |
| Câblage et contacts du rail | 15 $ | 8 $ | 5 $ |
| Assemblage | 60 $ | 30 $ | 15 $ |
| **Total par cellule** | **≈ 295 $** | **≈ 165 $** | **≈ 105 $** |

### Un hub

| Poste | 10 | 100 | 1 000 |
|---|---:|---:|---:|
| Boîtier économique, avec découpe d’écran | 134 $ | 76 $ | 50 $ |
| Lecteur UHF, module déjà certifié | 45 $ | 35 $ | 25 $ |
| Serrure 12 V avec contact d’état | 12 $ | 8 $ | 6 $ |
| Carte hub assemblée (ESP32-S3, deux RS-485) | 45 $ | 20 $ | 12 $ |
| Dalle tactile 5 po, 800 × 480 | 35 $ | 25 $ | 18 $ |
| Bloc d’alimentation 12 V 5 A certifié | 26 $ | 18 $ | 12 $ |
| Câblage | 15 $ | 8 $ | 5 $ |
| Rail mural | 35 $ | 20 $ | 12 $ |
| Assemblage | 70 $ | 35 $ | 18 $ |
| **Total par hub** | **≈ 415 $** | **≈ 245 $** | **≈ 160 $** |

### Un système : un hub et deux cellules

| Boîtier | 10 | 100 | 1 000 |
|---|---:|---:|---:|
| Économique | ≈ 1 000 $ | ≈ 580 $ | ≈ 370 $ |
| De référence (verre et anodisation) | ≈ 1 450 $ | ≈ 770 $ | non estimé |

**Non compris :** taxes, livraison, conception et prototypes des deux cartes (environ
300 à 800 $ de fabrication), frais fixes de sérigraphie et d’anodisation, gabarits.

## 3. Sources pour obtenir des devis

| Pièce | Sources à consulter |
|---|---|
| Corps en aluminium | [SendCutSend](https://sendcutsend.com/canada/), [uMake.ca](https://umake.ca), [Xometry](https://www.xometry.com/capabilities/sheet-metal-fabrication/); au Québec, QUALIFAB et EBM Laser |
| Verre trempé | MD Glass, Saint-Laurent |
| Lecteur UHF | [M5Stack U107](https://shop.m5stack.com/products/uhf-rfid-unit-jrd-4035), 79 USD; modules moins chers à échantillonner et à essayer |
| Écran | [Waveshare ESP32-S3-Touch-LCD-5](https://waveshare.com/esp32-s3-touch-lcd-5.htm) pour un prototype, avant la carte hub |

Les fabricants de tôlerie exigent des fichiers de mise à plat, qui n’existent pas encore.

## 4. À vérifier avant tout achat

1. Devis réels du corps, du verre et du rail : ce sont les postes les moins certains.
2. Localisation UHF dans un module en aluminium, module voisin compris (POC-01).
3. Courant, appel, échauffement et durée d’impulsion de la serrure (POC-03), puis
   calibre des fusibles et protection de chaque départ (POC-02).
4. Lisibilité du QR derrière le verre fumé (POC-04).
5. Un module RFID déjà certifié : une puce radio sur la carte exigerait une
   certification ISED/FCC propre.
