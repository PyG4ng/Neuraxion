# Protocole de validation

Ce document décrit comment on entraîne et comment on juge les modèles du projet. Il vaut pour POST /train comme pour les notebooks de comparaison, qui suivent tous les mêmes règles. Les valeurs sont dans `config/training.yaml`, que le code lit avec `load_config()`. Pour changer une valeur, on la change dans ce fichier et nulle part ailleurs (P2 le tient à jour). Le code se trouve dans `src/training/`.

## Périmètre et cible

On garde les prêts de 36 mois accordés entre juin 2007 et décembre 2015, à condition que leur statut soit terminé. Un prêt encore en cours n'a pas d'issue connue : le compter comme remboursé ou comme perdu fausserait la cible. Les prêts de 60 mois sont laissés de côté pour une raison proche. Un prêt de 60 mois accordé en 2015 se termine en 2020, alors que le jeu de données s'arrête fin 2018, donc une bonne partie de ces prêts n'est pas terminée. Le modèle ne couvre que les prêts de 36 mois, et la durée n'est pas un champ du formulaire.

La cible vaut 1 quand le prêt n'a pas été remboursé et 0 quand il l'a été. `clean()` la construit à partir de la colonne `loan_status`, dans une colonne appelée `target` :

| Statut dans le jeu de données | Cible |
|---|---|
| Charged Off | 1 |
| Default | 1 |
| Does not meet the credit policy. Status:Charged Off | 1 |
| Fully Paid | 0 |
| Does not meet the credit policy. Status:Fully Paid | 0 |

Les autres statuts (Current, In Grace Period et les différents retards Late) désignent des prêts en cours et sont écartés. Le contrat de données de P1 peut rappeler cette définition, mais c'est `config/training.yaml` que le code lit.

## Découpage dans le temps

On découpe selon la date d'octroi (`issue_d`) et non au hasard. Le modèle servira à juger des demandes futures, donc on le valide sur des prêts plus récents que ceux qui ont servi à l'entraîner. Un découpage au hasard mélangerait les années. Comme le taux de défaut et le profil des emprunteurs changent d'une année à l'autre, il donnerait un score trop optimiste.

| Partie | Période, bornes incluses | Rôle | Où sont les données |
|---|---|---|---|
| Entraînement | juin 2007 à décembre 2013 | ajuster le modèle | table d'entraînement PostgreSQL, `dev.parquet` |
| Validation | janvier à décembre 2014 | promotion, seuil de décision, comparaisons | table d'entraînement PostgreSQL, `dev.parquet` |
| Test | janvier à décembre 2015 | une seule mesure finale | `test.parquet` uniquement |

La validation est l'année qui précède le test. C'est ce qui ressemble le plus à la situation du test quand les données dérivent. Le modèle servi est celui qui a été entraîné sur 2007-2013. On ne le réentraîne pas sur 2007-2014, sinon la métrique qui a décidé de sa promotion ne serait plus celle du modèle en service.

La graine 42 sert partout : pour le tirage du préréglage rapide, pour les modèles qui ont une part de hasard et dans les notebooks. Deux exécutions sur les mêmes données donnent donc le même résultat.

## Pourquoi POST /train ne lit jamais le test

Le test sert à estimer une seule fois la performance du modèle final, sur des prêts qu'il n'a jamais vus. Si on s'en servait pour choisir quoi que ce soit (un modèle, une variable, un seuil), il deviendrait une seconde validation. La mesure finale serait alors trop optimiste, parce que nos choix auraient été faits pour bien marcher sur ces prêts-là. Or POST /train peut être lancé autant de fois qu'on veut, avec différents préréglages. S'il avait accès à 2015, chaque appel serait une occasion de regarder le test.

Trois verrous l'en empêchent. Le premier tient à la source des données : POST /train ne lit que la table d'entraînement de PostgreSQL, et l'ingestion n'y charge que les prêts de 2007 à 2014. Les prêts de 2015 n'entrent jamais dans la base. Le deuxième est dans le code depuis la tâche M1 : `temporal_split()` lève une erreur dès qu'une ligne est datée du 1er janvier 2015 ou après, et un test vérifie que l'entraînement s'arrête avant cette date. Le troisième porte sur l'accès au fichier : `test.parquet` n'est lu que par `read_test_frame()`, et seul le notebook 08 l'appelle, une fois, après le choix final (tâche D5). L'exploration ne regarde de 2015 que le nombre de prêts et la part de prêts terminés.

## Métrique et seuil de promotion

La métrique de promotion est la ROC-AUC calculée sur la validation 2014. On peut la lire comme la probabilité qu'un prêt en défaut tiré au hasard reçoive un score de risque plus élevé qu'un prêt remboursé tiré au hasard. Elle vaut 0,5 pour un modèle qui répond au hasard et 1 pour un classement parfait. Elle juge le classement des prêts sans dépendre du seuil de décision, et elle se compare directement au grade de LendingClub. C'est la seule valeur acceptée pour `promotion.metric` : `load_config()` refuse toute autre valeur dans le fichier, et `run_pipeline()` fait de même pour un protocole qu'un notebook lui passe directement.

Un modèle est promu si `metric_new >= threshold`, comme le demande le §6 du cahier des charges. Il doit aussi faire strictement mieux que le `@champion` en place, et avoir exactement les variables du contrat de données, sans quoi l'API ne pourrait pas le servir. Sans champion, ou face au modèle factice, il n'y a pas de ROC-AUC à battre. Le cahier des charges ne demande que le seuil : les deux autres conditions viennent de P3, et les conventions MLflow les détaillent. Le seuil est la ROC-AUC du grade seul sur 2014 (A=1 à G=7), calculée sans entraînement à partir des données ingérées. L'idée est qu'un modèle qui n'utilise ni le grade ni le taux d'intérêt doit faire au moins aussi bien que la note de LendingClub. La première exécution réelle (tâche M2) l'a mesurée à 0,65016 sur les 162 570 prêts de 2014. `promotion.threshold` vaut 0,6502 : la valeur est arrondie au-dessus, sinon un modèle à 0,6501 serait promu en faisant un peu moins bien que le grade. P1 la confirme dans le notebook 01 (tâche D2). Le seuil est lu dans la configuration et n'est jamais écrit en dur dans le code.

## Seuil de décision

Le seuil de décision est la probabilité de défaut à partir de laquelle on refuse un prêt. Il ne faut pas le confondre avec le seuil de promotion, qui porte sur la ROC-AUC. La règle est la même partout, dans `evaluate()` comme dans /predict : on refuse si la probabilité de défaut est supérieure ou égale au seuil, on accepte sinon.

POST /train choisit ce seuil sur la validation 2014 avec `choose_decision_threshold()`. La fonction essaie les seuils de 0,01 à 0,99 par pas de 0,01. Pour chacun, elle additionne le profit réalisé des prêts acceptés, c'est-à-dire `total_pymnt` moins `funded_amnt`, et elle garde le seuil qui donne la plus grande somme (le plus petit en cas d'égalité). Le seuil retenu est enregistré avec le run et sur la version du modèle (tag `decision_threshold`, voir les conventions MLflow de P3). /predict le renvoie dans sa réponse, et chaque ligne de la table des inférences le conserve. Dans le code comme dans l'interface, les deux noms restent distincts : `promotion_threshold` et `decision_threshold`.

Sur 2014, cette règle accepte presque tous les prêts. Un prêt remboursé y rapporte en moyenne 1 977 dollars et un prêt en défaut en coûte 4 180, mais les prêts les plus risqués ont aussi les taux d'intérêt les plus élevés, et ce taux compense le risque : même les 1 % de prêts que le modèle juge les plus risqués rapportent encore de l'argent en moyenne. Refuser un prêt fait donc presque toujours baisser le profit réalisé (première exécution réelle, tâche M2).

Le notebook 06 (tâche U3) détaille ce constat avec le contrat v1. Sur 2014, le seuil retenu vaut 0,87 pour la régression logistique de référence et 0,38 pour HistGradientBoosting, la configuration `default` : le premier ne refuse aucun prêt, le second en refuse 729 sur 162 570 (0,45 %), qui coûtent 42 584 dollars en tout. La politique qui refuse les grades E, F et G écarte 5,7 % des prêts et fait perdre 8,0 millions de dollars de profit réalisé. À nombre de refus égal, chaque modèle en perd moins que le grade et écarte plus de défauts. En refusant ses prêts les plus risqués d'abord, la régression logistique fait moins bien que si elle acceptait tout dès le premier refus, et HistGradientBoosting au-delà de 862 refus. Le seuil retenu se place donc au-dessus de presque toutes les probabilités prédites : c'est un seuil haut, qui ne refuse que des cas extrêmes, et non un filtre qui écarte une part fixe des demandes. Ces chiffres portent sur des prêts que LendingClub a déjà accordés : ils ne disent pas comment le seuil traiterait des demandes que LendingClub aurait refusées.

## Métriques suivies

`evaluate()` renvoie toujours les mêmes sept clés, calculées sur la validation. Seule `roc_auc` décide de la promotion. Les autres servent à comparer les modèles et à expliquer les choix.

| Clé | Ce qu'elle mesure |
|---|---|
| `roc_auc` | qualité du classement des prêts, du plus sûr au plus risqué |
| `pr_auc` | aire sous la courbe précision-rappel, plus parlante quand les défauts sont rares |
| `brier` | écart moyen au carré entre la probabilité prédite et l'issue réelle (plus il est bas, mieux c'est) |
| `precision` | part de vrais défauts parmi les prêts refusés |
| `recall` | part des défauts qui sont bien refusés |
| `acceptance_rate` | part des prêts acceptés |
| `realized_profit` | somme de `total_pymnt` moins `funded_amnt` sur les prêts acceptés, en dollars |

## Préréglages de POST /train

POST /train reçoit `{"preset": "default" | "rapide" | "faible"}`. Les trois préréglages gardent la même validation (toute l'année 2014) et la même graine.

| Préréglage | Données d'entraînement | Modèle | Durée visée | Usage |
|---|---|---|---|---|
| default | toute la période 2007-2013 | HistGradientBoosting, T1, V1 : choix final de M4 (notebook 07) | moins de 2 minutes | premier entraînement au démarrage |
| rapide | 50 000 prêts tirés avec la graine | HistGradientBoosting, T1, V1 : choix de M4 | moins de 30 secondes | démonstration en direct |
| faible | toute la période 2007-2013 | régression logistique sur `loan_amnt` et `annual_inc` | pas d'objectif | montrer un refus de promotion |

Le notebook 07 (tâche M4) a choisi default parmi douze configurations, avec une règle fixée avant de les entraîner. Avec le contrat v1, HistGradientBoosting avec T1 et V1 obtient 0,6690 de ROC-AUC sur 2014, au-dessus du seuil, et s'entraîne en quelques secondes. Sur les 50 000 prêts de rapide, la même configuration obtient 0,6598, encore au-dessus du seuil : rapide la prend donc aussi. POST /train le promeut quand il n'y a pas de ROC-AUC à battre (pas de champion, ou le modèle factice), et le refuse face au champion default (0,6690). Avec le contrat v0, la règle avait retenu T2 (0,6567), et rapide gardait la référence, que POST /train refusait.

Les deux variables du préréglage faible doivent exister dans le contrat de données. On s'attend à ce qu'elles prédisent mal le défaut à elles seules, ce qui doit placer le modèle nettement sous le seuil. La première exécution réelle (tâche M2) le confirme : 0,587 de ROC-AUC sur 2014, contre 0,6502 pour le seuil.

## Comparaisons dans les notebooks

Les notebooks 03 à 06 comparent des choix autour d'une configuration de référence : régression logistique, transformations T1 et variables V1 (section `reference` du fichier). Chaque notebook ne change qu'un facteur. Les résultats restent ainsi comparables d'un notebook à l'autre, et la synthèse (notebook 07) peut ensuite combiner les meilleurs choix. Tous utilisent le même découpage, la même fonction `evaluate()` et la même graine. La section `reference` ne bouge pas quand M4 met à jour default : relancés avant la soutenance, les notebooks donnent donc les mêmes résultats.

V1 regroupe les variables du contrat de données. V2 ajoute à V1 deux variables construites : le montant demandé sur le revenu annuel (`loan_amnt_to_income`) et l'encours renouvelable sur le revenu annuel (`revol_bal_to_income`). Un revenu nul, négatif ou manquant donne un ratio manquant. Deux autres variables étaient prévues au départ et ont été abandonnées. Le FICO moyen n'apporte rien, puisque `fico_range_high` se déduit toujours de `fico_range_low` (plus 4, ou 850 pour les 23 prêts à 845). L'ancienneté du crédit demanderait `earliest_cr_line`, une date absente du contrat, alors que ni le contrat ni l'API n'ont de type date.

T1 remplace les valeurs manquantes par la médiane (ou par la modalité la plus fréquente), standardise les variables numériques et code les catégories en one-hot. Une modalité jamais vue à l'entraînement donne une ligne de zéros. T2 reprend T1 avec trois ajouts : les montants passent au log1p avant la médiane (une variable numérique est un montant si son unité dans le contrat est dans `AMOUNT_UNITS`, par exemple `dollars` ou `dollars par an`, ou si son nom est dans `AMOUNT_COLUMNS` de `src/training/pipeline.py` ; avec le contrat v1, ce sont `loan_amnt`, `annual_inc`, `revol_bal`, `bc_open_to_buy` et `tot_hi_cred_lim`), chaque variable qui a des valeurs manquantes à l'entraînement reçoit une colonne 0/1 qui les signale, et les modalités de moins de 1 % des prêts d'entraînement sont regroupées dans une seule colonne. Une modalité jamais vue va dans cette colonne si elle existe, et donne sinon une ligne de zéros comme avec T1. T2 suit la définition du notebook 05 de P4, et run_pipeline donne les mêmes probabilités que ce notebook.

Pour changer un facteur, on passe à `run_pipeline()` un dictionnaire qui ne contient que ce qui change. Il est appliqué par-dessus la référence :

```python
from src.data import read_dev_frame
from src.training import comparison_tags, run_pipeline

df = read_dev_frame()  # 2007 à 2014, jamais 2015
result = run_pipeline(df, {"model": "hist_gradient_boosting"})
tags = comparison_tags(axe="modele", variante="hgb", lot="P2")
# {'axe': 'modele', 'variante': 'hgb', 'lot': 'P2', 'protocole': 'v1'}
```

Un dictionnaire peut porter son propre `name`. S'il prend le nom d'un préréglage de POST /train (default, rapide ou faible), son contenu doit être exactement celui de ce préréglage, sinon il est refusé : un run ne peut pas être étiqueté rapide sans en être un. Le résultat de `resolve_preset()` peut donc être repassé tel quel à `build_pipeline()` ou à `run_pipeline()`. La clé `features` choisit les variables du modèle. Absente ou à null, elle les prend toutes dans le contrat. Une liste vide est refusée, parce qu'elle vient le plus souvent d'un filtrage qui n'a rien gardé, et la prendre pour null ferait entraîner le modèle sur tout le contrat.

Chaque run de comparaison est enregistré dans l'expérience MLflow `credit-exploration` avec quatre tags : `axe`, `variante`, `lot` et `protocole`. `comparison_tags()` les construit. Elle refuse un `axe` ou un `lot` qui n'est pas dans la section `comparison_tags` du protocole, car une faute de frappe ferait disparaître le run du tableau de synthèse. `variante`, elle, accepte tout texte non vide.

| axe | Ce qui est comparé | Lot | Notebook |
|---|---|---|---|
| reference | grade seul, qui fixe le seuil de promotion | P1 | 01 |
| modele | régression logistique, HistGradientBoosting, forêt aléatoire si le temps le permet | P2 | 03 |
| pipeline | V1 contre V2 | P3 | 04 |
| transformation | T1 contre T2 | P4 | 05 |
| seuil | profit et taux d'acceptation selon le seuil, face à la politique qui refuse les grades E, F et G | P5 | 06 |
| synthese | les trois modèles croisés avec V1 et V2 et avec T1 et T2, choix final de default | P2 | 07 |
| test_final | modèle retenu évalué sur 2015, une seule fois | P1 | 08 |

`variante` est un nom court et libre (logreg, hgb, V2, T2...). `protocole` vaut `v1`. Dans la synthèse, la variante nomme la configuration (`hgb-V1-T2` par exemple), et le run de la configuration retenue porte un cinquième tag, `choix_final=oui`. Si le protocole change (dates, cible ou métrique), on passe à `v2` pour ne pas mélanger des runs qui ne se comparent plus.

## Fonctions de src/training

| Fonction | Fichier | Rôle | Écrite par |
|---|---|---|---|
| `load_config()`, `load_contract()`, `resolve_preset()`, `comparison_tags()` | config.py | lire le protocole et le contrat, compléter un préréglage, construire les tags | C2, déjà réelles |
| `clean(df)` | cleaning.py | cible, valeurs impossibles, doublons, types | M1 |
| `temporal_split(df, cfg)` | split.py | entraînement et validation, refus de 2015 | M1 |
| `build_pipeline(preset, contract)` | pipeline.py | pipeline scikit-learn non entraîné : variables, transformations, modèle | M2 |
| `evaluate(y, proba, decision_threshold, profit=None)` | validation.py | les sept métriques | M2 |
| `choose_decision_threshold(y, proba, profit)` | validation.py | seuil qui maximise le profit réalisé | M2 |
| `run_pipeline(df=None, preset="default")` | pipeline.py | tout l'enchaînement, sans MLflow | M2 |

`run_pipeline()` n'appelle jamais MLflow. Elle renvoie un `PipelineResult` : modèle entraîné, paramètres, métriques, nom et valeur de la métrique de promotion, seuil de décision, colonnes d'entrée, exemple d'entrée et version du contrat. P3 l'enregistre dans MLflow et décide de la promotion avec `should_promote()`. Sans DataFrame, `run_pipeline()` lit elle-même la table d'entraînement de PostgreSQL avec `read_training_frame()`, et c'est ainsi que `train_and_promote(preset)` l'appelle. Les notebooks lui passent `read_dev_frame()`, et les tests des données factices.

Toute la transformation des variables se trouve dans le pipeline scikit-learn que renvoie `build_pipeline()`, y compris le calcul des deux ratios de V2 (montant sur revenu et solde renouvelable sur revenu). L'entraînement et /predict appliquent donc exactement les mêmes règles, comme le demande le §6 du cahier des charges. `clean()` ne construit aucune variable d'entrée : /predict n'applique que le pipeline, et une variable calculée dans `clean()` lui manquerait.

Certaines colonnes ne sont jamais des variables d'entrée. Ce sont la cible et `loan_status`, `issue_d`, `funded_amnt` et `total_pymnt` (qui servent au découpage et au calcul du profit, et `total_pymnt` n'est connu qu'à la fin du prêt), et aussi `grade`, `sub_grade` et `int_rate` (hypothèse H3), avec `installment` et `funded_amnt_inv`. Les colonnes des sections `forbidden_columns` et `service_columns` du contrat de données s'y ajoutent. `run_pipeline()` lève une erreur si une variable du contrat en fait partie, quel que soit le préréglage, et de même pour les `features` d'un préréglage. Ces `features` doivent aussi faire partie du contrat, puisque /predict ne reçoit que les variables du contrat. Une colonne connue seulement après l'octroi, comme `recoveries`, ne peut donc pas entrer dans le modèle par ce biais. Pour la même raison, `run_pipeline()` refuse d'entraîner sans un contrat de données qui liste les variables : sans lui, rien ne dirait quelles colonnes sont connues au moment de la demande. Une colonne demandée mais absente des données est refusée elle aussi. Un préréglage qui contient une clé inconnue (une faute de frappe comme `transfromation`) est refusé de la même façon.

Le modèle vient de la clé `model` du préréglage : `LogisticRegression(max_iter=2000)` pour logistic_regression, `HistGradientBoostingClassifier()` pour hist_gradient_boosting et `RandomForestClassifier()` pour random_forest. Les `model_params` du préréglage complètent ces réglages, puis `random_state` reçoit la graine du protocole. Un paramètre que le modèle ne connaît pas donne une erreur claire. La première étape du pipeline remet les types à plat (nombres en float64, le reste en object, manquants en NaN), pour que les prêts de l'entraînement et les lignes reçues par /predict suivent le même chemin. Les fonctions des étapes (`to_model_types`, `add_v2_ratios`, `v2_feature_names_out` et `log1p_nonnegative`) sont enregistrées avec le modèle par leur nom. Il ne faut donc ni les renommer ni les déplacer, sinon les modèles déjà enregistrés ne se rechargent plus.

Après le découpage, `run_pipeline()` trie l'entraînement et la validation sur la date, puis sur toutes les autres colonnes. Le résultat ne dépend donc pas de l'ordre dans lequel PostgreSQL renvoie les lignes : le tirage de rapide prend les mêmes prêts, et HistGradientBoosting ou la forêt voient les lignes dans le même ordre. Si l'entraînement ou la validation n'a qu'une classe (que des prêts remboursés, par exemple), la fonction s'arrête sur une erreur au lieu d'entraîner un modèle qui ne peut rien apprendre. Il en va de même si `total_pymnt` ou `funded_amnt` manque, puisque le seuil de décision se choisit sur le profit.

Un DataFrame passé à `run_pipeline()` doit déjà être limité au périmètre, c'est-à-dire aux prêts de 36 mois. La table de D1 et `dev.parquet` le sont déjà. Si un DataFrame a une colonne `term` (le fichier Kaggle lu à la main, par exemple), un prêt d'une autre durée, ou sans durée, donne une erreur.

Appelée sans DataFrame, `run_pipeline()` lit la table d'entraînement avec `read_training_frame()` (D1). PostgreSQL doit donc tourner, avec la table remplie par l'ingestion, sinon l'erreur de D1 s'affiche (variables PostgreSQL absentes, serveur injoignable ou table vide). `run_pipeline()` n'entraîne jamais en silence sur des prêts factices, qui donneraient des métriques sans rapport avec les vrais prêts. Pour un essai sur des prêts factices, on les passe soi-même, par exemple `run_pipeline(make_synthetic_loans(1000, 42), "rapide")`. Le paramètre `data_source` des `params` dit d'où viennent les prêts : `dataframe` quand l'appelant les passe, `postgresql` quand ils viennent de la table d'entraînement. Il remplace l'ancien `stub: True`. Sur des prêts factices, la promotion ne dit rien des vrais prêts : sur 1 000 prêts de `make_synthetic_loans()`, default obtient 0,657 de ROC-AUC et passe le seuil, alors que rapide (0,640) et faible (0,555) restent dessous.

MLflow 3 enregistre les modèles scikit-learn au format skops, et refuse un modèle qui contient des types que skops n'autorise pas d'office. C'est le cas des fonctions des étapes et des arbres de HistGradientBoosting et de la forêt. La liste `SKOPS_TRUSTED_TYPES` de `src.training` les donne tous, et P3 la passe à `mlflow.sklearn.log_model(..., skops_trusted_types=list(SKOPS_TRUSTED_TYPES))`.
