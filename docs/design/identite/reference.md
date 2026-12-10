# Identité Aegis — référence commune Web et iOS

Direction « Lumière du hub », révision v3 **sans illustration du matériel**,
retenue par Philippe le 21 octobre 2026, avec le logo provisoire Aegis Core. Les
versions finales du logo viendront du designer de Philippe. Issue : #79.

**Révision du 9 décembre 2026.** La section « Révision V3 : verre et mouvement »
en fin de document (#266, #267) remplace les règles qu'elle nomme; le reste du
document reste en vigueur tel quel.

**Propriété.** Cette référence et le dossier `assets/` appartiennent à la
session API/Web, pour Philippe, comme le [glossaire](../../localisation/glossaire.md) de la localisation.
La session iOS propose ses ajouts ou corrections par message ou dans l'issue
concernée. Chaque plateforme garde ses propres maquettes : `docs/design/manager-*`
pour le Web, `docs/design/mobile-*` pour iOS.

## Sources

| Fichier | Rôle |
|---|---|
| `v3/aegis-design-v3-sans-hub.html` | Aperçu sombre, clair et présentation du logo |
| `v3/aegis-lumiere-du-hub-v3.html` | Source de la maquette mobile |
| `v3/web/aegis-web-v3-pour-claude.html` | Maquette Web interactive : thèmes et langues simulés, aucun appel au backend; police chargée depuis Google Fonts pour l'aperçu seulement |
| `v3/web/aegis-web-v3.html` | Source de la maquette Web |
| `assets/aegis-core-logo.svg` | Signature complète pour fond clair (400 × 100) |
| `assets/aegis-core-logo-dark.svg` | Signature complète pour fond sombre (400 × 100) |
| `assets/aegis-core-mark.svg` | Symbole seul (64 × 64) |
| `assets/aegis-core-mark-dark.svg` | Symbole seul pour fond sombre (64 × 64), extrait sans modification du groupe de `aegis-core-logo-dark.svg` par la session iOS |

Les fichiers fournis sont conservés tels quels; le symbole sombre en est extrait sans autre changement. La maquette mobile est une
référence d'identité : ni du code à reproduire au pixel près, ni une mise en page
à agrandir pour le Web.

## Ce qui définit l'identité

- le logo abstrait : un A géométrique ouvert avec un noyau central, sans lien
  avec le casier;
- la typographie, la composition resserrée et la lumière localisée;
- deux apparences franchement différentes qui partagent la même hiérarchie et
  les mêmes composants.

Sur les écrans d'entrée des applications : ni hub, ni cellules, ni illustration
3D, ni anneaux décoratifs. Les schémas matériels et la documentation du projet ne
sont pas concernés.

## Palettes sémantiques (valeurs de la maquette v3)

| Rôle | Sombre profond | Clair minéral |
|---|---|---|
| Fond | `#070C13` | `#F5F7FB` |
| Bandeau supérieur | `#070D17` | `#EDF2FA` |
| Surface, panneau | `#0D1520` | `#FFFFFF` |
| Champ | `#141F2D` | `#F3F5F9` |
| Texte | `#F1F5FC` | `#122339` |
| Texte secondaire | `#ABB9CD` | `#53647B` |
| Bordure | `#2B3B50` | `#D7DFE9` |
| Accent (liens, mise en valeur) | `#8CAEFF` | `#234BCE` |
| Bouton principal | `#315EE8`, texte `#FFFFFF` | `#234BCE`, texte `#FFFFFF` |
| Noyau du logo (décoratif) | `#64D8EB` | `#087A9B` |
| Halo (lumière localisée) | `#193E7355` | `#92B8F73A` |
| Anneau de focus | `#70A7FF30` | `#5B81C32B` |
| Erreur : fond, texte | `#3B2024`, `#FFC9CB` | `#FFF0F1`, `#9E2837` |

Ces valeurs viennent de la maquette. Mesurées sur les rendus Web, la bordure des
champs (1,60 / 1,39:1) et l'anneau de focus translucide (1,39 / 1,21:1) n'atteignent
pas le contraste de 3:1 exigé pour les composants (WCAG 2.2, 1.4.11). Philippe a
adopté, le 21 octobre 2026, les corrections suivantes :

| Rôle ajouté | Sombre profond | Clair minéral | Mesure |
|---|---|---|---|
| Bordure des contrôles | `#5B6F88` | `#7A8BA1` | 3,53 / 3,48:1 |
| Focus : anneau plein de 2 px, décalé de 2 px | `#8CAEFF` | `#234BCE` | 6,29 à 8,98:1 sur les rendus |
| Élément sélectionné ou survolé | `#13213A` | `#E8EEFC` | Navigation |
| Contrôle désactivé : fond, texte | `#1A2437`, `#8A99AF` | `#E3E8F1`, `#52627A` | Bouton verrouillé après 429 |

Le halo translucide peut accompagner le focus, jamais le remplacer. Sur iOS, la
bordure passe à la couleur de texte secondaire avec « Augmenter le contraste ».

**Couleurs métier.** Les statuts (prêt, bloqué, à vérifier, en cours, anomalie)
gardent leur sens et leurs rôles de chaque plateforme; ils sont revérifiés sur les
nouveaux fonds. L'information utilise un bleu lisible, distinct des états de
succès, d'avertissement et d'erreur, sans teinte indigo (décision de Philippe,
21 octobre 2026). Le cyan du noyau est
décoratif : il ne signifie jamais « disponible », « connecté » ni « sécurisé ».

**Application Web (#79).** `apps/admin-web/src/styles/tokens.css` reprend les
palettes et les rôles adoptés de cette référence, qui prévaut en cas d'écart; les
valeurs ne viennent pas de la maquette Web. Le symbole y est copié à l'identique
dans `apps/admin-web/src/assets/brand/`; une version finale remplace les deux
copies et les originaux de `assets/` dans le même changement.

## Règles d'usage du logo

- Utiliser les fichiers fournis, sans les redessiner, les recolorer, les étirer
  ni leur ajouter ombre, halo ou contour. Garder les proportions (signature
  4 : 1, symbole 1 : 1).
- Dans les applications : symbole clair (`aegis-core-mark.svg`) sur fond clair,
  symbole sombre (`aegis-core-mark-dark.svg`) sur fond sombre, suivi du mot
  « aegis » en texte; le symbole seul quand la place manque. Les signatures
  complètes restent des références de présentation.
- Rendre l'asset remplaçable : un seul composant ou une seule ressource par
  plateforme, sans copie du tracé dans le code.
- Limite connue : dans les deux signatures, « aegis » et « CORE » sont du texte
  SVG en police Inter (Arial à défaut). Leur rendu varie selon l'appareil tant
  que le designer n'a pas converti ce texte en tracés. Le symbole seul, sans
  texte, n'a pas cette limite.
- Tailles mesurées sur les rendus Web : le A reste lisible dès 16 px et le noyau
  se lit comme un losange dès 20 px; 24 px est la taille minimale recommandée du
  symbole (iOS fait la même recommandation, rendu vérifié à 34 pt). Dans l'en-tête
  Web, le symbole mesure 28 px, 24 px en format compact.
- Le nom et le logo ne se traduisent pas.

## Marque commune et noms d'application

**Décisions de Philippe, 21 octobre 2026.** Aegis Studio est le collectif de
Jimmy et Philippe; Aegis est le produit. L'harmonisation des crédits « Aegis
Studio » est reportée à une tâche ultérieure, qui conserve les auteurs identifiés
et les ADR acceptés. La marque commune est « Aegis »,
portée par le symbole. Chaque application garde son nom : Aegis Manager (Web),
Aegis Mobile (iOS), Aegis Control (API). Sur les écrans d'entrée des deux
plateformes, la signature temporaire est le symbole suivi de « aegis » seul,
**sans « CORE »**, écrit dans la police de la plateforme. « Aegis Core » ne
renomme ni les applications, ni les modules, ni les routes. Les signatures SVG
complètes (`aegis-core-logo*.svg`) ne sont pas utilisées dans les applications.

## Typographie et logo sur le Web (décision de Philippe, 21 octobre 2026)

- Le Web conserve Geist, déjà autohébergé, sans nouvelle police; iOS garde la
  police du système et Dynamic Type. Les plateformes partagent la hiérarchie, les
  couleurs et le symbole, pas la police.
- Échelle Web : texte courant et champs 16 px, texte secondaire environ 14 px;
  graisse 400 pour le texte, 500 pour les libellés, 600 pour les titres; la grande
  promesse s'adapte à la largeur.
- Logo Web temporaire : `assets/aegis-core-mark.svg` (ou sa version sombre) suivi
  du mot « aegis » composé en Geist, dans un composant unique et remplaçable. Pas
  d'Inter ajouté pour les signatures SVG, pas de géométrie du symbole recopiée en
  CSS.
- À demander au designer pour les versions finales, attendues sous deux à sept
  jours : signatures vectorisées, versions mono, claire et sombre, petite taille et
  règles d'espacement.

## Composition Web

- En-tête : identité « Aegis » et « Manager », choix « Français / English ».
- Bureau : promesse typographique à gauche, formulaire à droite.
- Petit écran : le formulaire passe en premier.
- Aucun hub, coffre, orbite, console simulée ni métrique décorative; pas de
  lavande omniprésente.

## Hiérarchie

1. Marque, puis signature texte, puis titre de l'écran.
2. Une seule action principale par écran.
3. La lumière localisée accompagne la marque; elle n'éclaire ni le formulaire ni
   les messages d'erreur.
4. Aucun faux indicateur « connecté » ou « sécurisé » avant l'authentification.

## Plateformes

- **Web :** adapté au bureau, au clavier et à l'administration (barre latérale,
  listes, dossiers); sélecteur d'apparence existant conservé.
- **iOS :** natif (HIG), apparence du système, sans sélecteur de thème dans cette
  tranche.

## Vocabulaire

Les termes métier suivent le [glossaire](../../localisation/glossaire.md).
Textes de marque retenus par Philippe le 21 octobre 2026 :

- signature commune « Prêt. Autorisé. Prouvé. » / « Ready. Authorized. Proven. »
  (« Prêt » au sens de `READY`);
- accroche secondaire « L’essentiel, sous contrôle. » / « What matters, under
  control. »;
- description « Disponibilité, conformité et traçabilité de vos équipements. » /
  « Equipment availability, compliance and traceability. ».

« Espace technicien » / « Technician access » reste une proposition d'iOS.

## Décisions ouvertes

- Versions finales du logo par le designer (attendues sous deux à sept jours) :
  signatures vectorisées, versions mono, claire et sombre, petite taille et
  règles d'espacement.
- Imposer ou non les formats `fr-CA` et `en-CA` sur iOS.

## Révision V3 : verre et mouvement (9 décembre 2026, #266 et #267)

Décision de Philippe du 9 décembre 2026, consignée dans les issues
[#266](https://github.com/PhilJordan18/aegis/issues/266) (Manager) et
[#267](https://github.com/PhilJordan18/aegis/issues/267) (Aegis Mobile). La
référence contraignante est la page canvas « D · V3 Manager » (et « D · V3
Mobile (iOS) » pour iOS) de
[Aegis Manager — Élévation du dashboard](https://claude.ai/artifact/37qPQPJ1oSytb1hwpo9nmi) :
les planches sont reproduites fidèlement; tout écart, même petit, est d'abord
montré en image rendue et approuvé par Philippe avant d'être construit. Cette
section ne réécrit rien au-dessus d'elle : elle dit ce qu'elle remplace.

### Ce que la révision remplace

| Règle antérieure (sections ci-dessus) | Révision V3 |
|---|---|
| « Surfaces opaques »; aucun verre, aucun dégradé (règle reprise par le contrat Web, §0.1) | Les cartes, tuiles, pastilles de navigation, boutons secondaires et panneaux sont des **surfaces de verre** teintées du bleu acier du casier (valeurs ci-dessous). Les champs, puces de statut et cellules restent lisibles sur ce verre. |
| « La lumière localisée accompagne la marque; elle n'éclaire ni le formulaire ni les messages d'erreur » (Hiérarchie, point 3) | Une **ambiance de fond** faite de trois lueurs radiales fixes ou en dérive lente, derrière toute la page. Elle n'éclaire toujours aucun message d'erreur : les erreurs restent sur des surfaces à contraste mesuré. Le halo du logo des écrans d'entrée disparaît au profit de cette ambiance. |
| Bouton principal en accent (`#315EE8` / `#234BCE`, texte blanc) | Bouton principal **en encre**, pilule : fond `#F1F5FC` et texte `#070C13` en sombre; fond `#122339` et texte `#FFFFFF` en clair. L'accent reste celui des liens, de l'avatar, de la sélection, du focus et de la carte de tête d'une opération. |
| Fond clair `#F5F7FB` | Fond clair **`#DCE5F3`** sur les pages de verre (le verre a besoin d'un fond teinté pour se lire); `#F5F7FB` reste la valeur du landing et des pages encore opaques. |
| Rayons : panneau 20 px, carte 16 px, contrôle 12 px (jetons Web) | Carte et tuile **28 px**, cellule 18 px, panneau de compte 24 px, boutons et pastilles en **pilule** (999 px). |
| « Aucune animation au-delà de 240 ms » (jetons de mouvement Web) | **Mouvement événementiel** : chaque animation suit un état confirmé par le serveur, jamais une supposition. Durées et comportements sur la planche « Boutons et mouvements », résumés ci-dessous. |
| Web : barre latérale de six entrées | Web : **barre supérieure à trois entrées** (Aujourd'hui, Parc, Activité) avec sous-onglets; compte, langue, état du service, mot de passe, site public et déconnexion derrière l'avatar. |
| iOS : « apparence du système, sans sélecteur de thème » | iOS : inchangé sur ce point. iOS suit « Réduire les animations » du système, n'a **ni panneau Affichage ni ambiance en mouvement permanent** (#267). |

### Ce qui ne change pas

- Le logo, ses règles d'usage et ses fichiers; la typographie (Geist sur le Web,
  police du système sur iOS); les textes de marque; les palettes sémantiques et
  les rôles de statut (`ready`, `blocked`, `unknown`, `progress`, `anomaly`,
  `info`, `neutral`) et leurs formes : un statut n'est jamais porté par la
  couleur seule.
- Les règles de lecture : aucun zéro sur une lecture en échec, « N+ » sur une
  lecture partielle, « Non actualisé » sur une donnée périmée, l'instant de la
  dernière lecture réussie toujours visible. Aucun réglage d'affichage ne change
  les données montrées.
- Le client ne calcule rien que le serveur n'ait évalué : ni aptitude, ni
  retard, ni durée écoulée depuis un instant serveur.
- Le contraste WCAG 2.2 AA du texte sur le verre, mesuré sur les rendus dans
  les deux thèmes (voir « Vérifications à produire »).

### Valeurs de la planche (source : feuille de style de la page canvas)

| Rôle | Sombre profond | Clair minéral |
|---|---|---|
| Fond de page des écrans de verre | `#070C13` | `#DCE5F3` |
| Verre (fond des cartes, tuiles, pastilles, boutons secondaires) | `rgba(122, 146, 186, 0.13)` | dégradé 140° `rgba(255,255,255,0.74)` → `rgba(255,255,255,0.46)` à 45 % → `rgba(214,227,248,0.34)` |
| Bordure du verre | `rgba(190, 210, 240, 0.17)` | `rgba(255, 255, 255, 0.90)` |
| Reflet haut (ombre interne de 1 px) | `rgba(255, 255, 255, 0.07)` | `rgba(255, 255, 255, 0.95)` |
| Verre intérieur (cellules, icônes rondes, rangs, champs, segments) | `rgba(255, 255, 255, 0.08)` | `rgba(18, 35, 57, 0.07)` |
| Panneau de compte et Affichage | `rgba(14, 23, 36, 0.80)` | `rgba(248, 251, 255, 0.90)` |
| Flou | `blur(22px) saturate(1.35)`; panneaux `blur(30px) saturate(1.4)` | idem |
| Ombre portée des cartes | aucune | `0 10px 28px rgba(38,70,130,0.12), 0 1px 2px rgba(38,70,130,0.08)` |
| Ambiance : lueur A (accent) | `rgba(49, 94, 232, 0.30)`, 640 × 460 px à 76 % / 30 % | `rgba(86, 134, 240, 0.50)` |
| Ambiance : lueur B (acier) | `rgba(111, 134, 168, 0.22)`, 760 × 520 px à 14 % / 82 % | `rgba(96, 124, 170, 0.46)` |
| Ambiance : lueur C (cyan du noyau, décoratif) | `rgba(100, 216, 235, 0.08)`, 520 × 380 px à 92 % / 88 % | `rgba(72, 200, 226, 0.34)` |
| Carte de tête, gravité élevée | dégradé 120° `rgba(196,52,60,0.62)` → `rgba(150,48,78,0.34)` à 46 % → `rgba(122,146,186,0.16)`; bordure `rgba(255,150,150,0.30)`; texte blanc | dégradé 120° `rgba(246,176,174,0.85)` → `rgba(250,214,216,0.70)` à 46 % → `rgba(255,255,255,0.55)`; bordure `rgba(200,38,43,0.25)`; texte `#122339`, secondaire `#4A3038` |
| Carte de tête, lecture en erreur (ambre) | dégradé 120° `rgba(190,130,20,0.42)` → `rgba(150,110,40,0.22)` à 50 % → `rgba(122,146,186,0.14)`; bordure `rgba(255,210,122,0.28)` | dégradé 120° `rgba(255,224,160,0.90)` → `rgba(255,240,209,0.70)` à 50 % → `rgba(255,255,255,0.55)`; bordure `rgba(168,100,0,0.25)` |
| iOS, carte de tête d'une opération guidée (bleu) | dégradé 135° `rgba(49,94,232,0.85)` → `rgba(49,94,232,0.45)` à 55 % → `rgba(122,146,186,0.22)` | `#2F5BE0` → `rgba(41,84,214,0.92)` → `rgba(58,96,196,0.80)` |
| iOS, succès (vert) et échec (rouge doux) | vert `rgba(18,130,77,0.88)` → `0.50` → acier; rouge comme la carte de gravité élevée | vert `#0F7A48` → `rgba(15,122,72,0.92)` → `rgba(30,120,96,0.80)`; rouge comme en clair ci-dessus |
| iOS, barre d'onglets flottante | `rgba(16, 26, 40, 0.72)`, `blur(28px)` | `rgba(255, 255, 255, 0.62)` |

Les couleurs de gravité et de résultat de ces cartes sont des **fonds de
carte**, pas de nouveaux rôles de statut : la puce de statut, son icône et le
texte écrit portent toujours le sens.

### Mouvement (planche « Boutons et mouvements », Manager)

| Comportement | Durée | Règle |
|---|---|---|
| Silhouettes de verre au chargement | dès 0 ms | Chaque carte prend sa forme finale, titres déjà écrits; aucun chiffre, aucun « rien à traiter » avant la première lecture réussie |
| Remplissage en ordre | 60 ms d'écart | Chiffre, carte de tête, tuiles de gauche à droite, file, casiers |
| Entrée d'un bloc | 280 ms | Monte de 12 px, de flou à net |
| Grand chiffre | 600 ms | Compte de l'ancienne valeur à la nouvelle après une relecture |
| Reconnaître | 320 ms | La ligne se replie, la file se resserre, le chiffre descend |
| Nouvelle anomalie | 420 ms, une fois | La carte de tête glisse en place avec une lueur de sa couleur, puis reste fixe |
| Cellule de casier | 200 ms | Fondu à chaque changement d'état; contour pointillé quand l'état n'est plus actualisé |
| Lecture en erreur | 200 ms | La carte ambre remplace la carte de tête en fondu, sans secousse |
| Changement de page | 260 ms | La pastille glisse, l'ancien contenu s'efface, le nouveau se recompose bloc par bloc |
| Recomposition au défilement | liée au défilement | Décalage de 16 px, échelle 0,97 vers 1, fondu; rejouée à chaque retour à l'écran |
| Panneau de compte | 180 ms | Fondu et léger agrandissement depuis l'avatar; Affichage glisse depuis la droite |
| Ambiance du fond | cycle de 60 s | Les lueurs dérivent; en pause si l'onglet est caché ou si les animations sont réduites |
| Bouton, survol / appui / en cours | 120 ms / 90 ms à 96 % / reflet en boucle de 1,1 s | Sept états : repos, survol, appui, en cours, confirmé (1,2 s puis repli), refusé (secousse courte, motif écrit dessous), indisponible. Le libellé reste lisible à chaque instant; aucune roue ne le remplace; un second clic ne part pas |
| Squelette de chargement | aucun | Filet fixe, sans déplacement : un reflet mobile sous le verre faisait recalculer le flou de chaque carte à chaque image et privait la page de temps de calcul pendant le chargement (#268) |

`prefers-reduced-motion` l'emporte sur tout réglage : fondus simples ou
instantané, aucun déplacement, ambiance fixe, reflet remplacé par un filet fixe.
iOS : mêmes principes avec « Réduire les animations » (fondus, secousse retirée,
motif écrit et retour haptique conservés), retours haptiques seulement à la fin
d'une opération.

### Vérifications à produire avant livraison

- Contraste de chaque texte visible sur le verre, mesuré sur les pixels rendus
  (méthode de `manager-v3/verify/contrast.mjs`), dans les deux thèmes, y compris
  sur les lueurs d'ambiance et sur les cartes de tête dégradées; seuil 4,5:1
  (3:1 à 24 px et plus) et 3:1 pour les bordures de contrôles.
- Rendus sombre, clair et mouvement réduit comparés aux planches, revus par la
  QA.
- Fluidité : 50 images par seconde au défilement de la page Aujourd'hui sur le
  portable de démonstration avec l'ambiance en mouvement; sinon l'ambiance est
  livrée « Fixe » par défaut (#266). Décision du 9 décembre 2026 : livrée
  « Fixe » par défaut (voir « Ambiance fixe par défaut » plus bas).

### Décisions de cette révision

Tranchées par Philippe le 9 décembre 2026 (corps de l'issue #266, section
« Decisions of 2026-12-09 ») :

- Durées : le client n'en calcule aucune. La grande ligne montre la date et
  l'heure du serveur avec leur libellé (« Dernier signal · 25 nov. · 16 h 17 »,
  « Due le · … », « Valide · jusqu'au 30 avr. »). Une durée n'apparaît que si
  l'API la fournit.
- Approuvés et construits : session expirée sur la page de connexion
  (V3ConnexionExpiree), tiroir de navigation sous 560 px (V3Tiroir), dialogue
  de formulaire sur verre (V3Dialogue), dont l'habillage vaut pour tous les
  dialogues de formulaire.
- Approuvés : états d'erreur de la page de connexion et en-tête du landing
  défilé ou sur mobile.
- Approuvés : puces d'état avec les icônes vérifiées de 18 px (V3Puces; la
  marque de 9 px est abandonnée partout); listes longues en tableaux sur verre
  au-dessus de 1024 px (Audit, Réservations, puis historique des prêts et
  opérations sur le même modèle), cartes sous 1024 px. Les planches V3Prets et
  V3Audit montrent désormais ces tableaux.

### Approuvés le 9 décembre 2026 et construits sur la branche de #266

Approuvés par Philippe (« Oui, je valide ») et consignés dans le corps de
l'issue #266; plus aucune largeur ni aucun état de #266 n'est ouvert côté
design :

- V3Tableaux : tableau des prêts (Statut, Équipement, Titulaire, Retrait,
  Retour prévu ou effectif), tableau des opérations physiques (Statut,
  Opération, Équipement, Utilisateur, Cellule, Créée) avec pagination, état
  filtré vide « Aucune opération pour ces filtres. » avec « Tout afficher ».
  Toutes les colonnes dès 1024 px; cartes sans libellés de colonne dessous.
- V3Dialogues : nouvelle unité, nouveau modèle, horaire du casier,
  emplacement, identifiant, confirmations d'archivage et de révocation (focus
  initial sur « Annuler »), refus du serveur avec erreur de champ, absence de
  réponse du service avec « Réessayer ». Textes existants de l'application.
- 1024 px (V3_1024, V3Parc_1024, V3Prets_1024, V3Menu_1024) : barre
  inchangée, entrées dans la barre; tuiles 3 + 2; file puis casiers empilés;
  Activité empile la liste puis le dossier et garde les tableaux complets
  jusqu'à 1279 px; Parc garde liste et détail côte à côte.
- 390 px (V3_390, V3Parc_390, V3Prets_390, V3Menu_390) : barre avec bouton de
  menu (V3Tiroir) et avatar; une colonne; tuiles 2 + 2 + 1; actions de la file
  sur toute la largeur sous chaque ligne; sous-onglets sur une ligne; panneau
  du compte sur toute la largeur sous la barre (marges de 12 px, ancré à la
  barre).

### Ajustements à l'intégration Web (#266)

Amendements apportés par Web sur la branche de #266, avec l'accord de Design
(« amende-le sur la branche si une valeur te paraît fausse à l'intégration »).
Philippe a demandé le 9 décembre 2026 qu'ils soient montrés en image avant/après
avec les ratios mesurés : `ajustements-web-266/contraste-avant-apres.png`,
publiée aussi dans la PR #268.

**Teintes foncées pour le contraste sur le verre.** Le texte posé sur le verre
est mesuré contre le pire composite (fond nu, fond sous chaque lueur
d'ambiance, chaque arrêt du dégradé de verre) dans
`apps/admin-web/src/styles/tokens.test.ts`. Pour atteindre 4,5:1 (3:1 pour les
bordures de contrôle), six valeurs ont changé de clarté sans changer de teinte :

| Jeton | Clair : avant → V3 | Sombre : avant → V3 |
|---|---|---|
| `--ag-text-2` | `#53647B` → `#445164` | `#ABB9CD` → `#B8C4D5` |
| `--ag-text-3` | `#5B6B80` → `#465262` | inchangé |
| `--ag-accent-text` | `#234BCE` → `#1E42B8` | inchangé |
| `--ag-control-border` | `#7A8BA1` → `#5C6C82` | `#5B6F88` → `#6B819C` |

Pour le Web, les jetons de `apps/admin-web/src/styles/tokens.css` font foi.

**Ambiance fixe par défaut.** Mesure du 9 décembre 2026, Chromium sans GPU
(conteneur infonuagique, 1440 × 900) : 60 i/s avec l'ambiance fixe, 31 à 37 i/s
avec la dérive (le flou du verre est recalculé à chaque image). Décision de
Philippe du 9 décembre 2026 : l'ambiance est livrée « Fixe »; la dérive ne
démarre que si on choisit « En mouvement » dans Affichage, et ce choix est
mémorisé. Aucune mesure de fréquence n'est faite dans le navigateur. La mesure
sur le portable de démonstration reste à faire par Philippe s'il active la
dérive.

**Hauteur d'Aujourd'hui à 390 px.** Décision de Philippe du 9 décembre 2026 :
la composition V3_390 est gardée telle qu'approuvée; le plafond de §8.10 du
contrat devient 3600 px (4000 px quand une lecture n'est plus actualisée), sur le
jeu de référence de §8.6. La hauteur est mesurée sur la colonne principale, qui
est le conteneur de défilement depuis #249.

**Erreurs de la page de connexion.** Les états d'erreur approuvés le 9 décembre
2026 placent l'avis au-dessus des champs, dans la carte; les autres décisions de
#79 restent (zone annoncée, aucun saut, erreur de champ sous chaque champ). §9.5 du
contrat est mis à jour en conséquence (#268). Sur
le thème clair, le titre et le texte de l'avis tirent `--fg` vers `--ag-text`
(72 %) et le pied de page `--ag-text-2` vers `--ag-text` (60 %) : mesurés sur les
pixels rendus, au moins 5,6:1 à 1024 et 390 px.

**Puces de statut.** Décision de Philippe du 9 décembre 2026 (planche
« Puces ») : la puce V3 de 26 px garde l'icône de 18 px vérifiée de
`StatusChip`, dans la pilule, les couleurs et le texte de la planche; la marque
de 9 px des premières planches est abandonnée partout.
