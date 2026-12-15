<p align="center">
  <img src="public/images/Revive-Backend-Banner-Transparent.png" alt="Revive Backend" width="100%">
</p>

<p align="center">
  <b>🇫🇷 Français</b> · <a href="#-english">🇬🇧 English</a>
</p>

# Revive Backend `v1.0.0`

## 🇫🇷 Français

**Revive Backend** est le backend du launcher **Revive** (OGFN / Fortnite OG). C'est un fork d'**ATLAS Backend**, avec une interface console aux couleurs de Revive, disponible en **français** et en **anglais**.

### Fonctionnalités

- **CurveTables** : activer/désactiver, éditeur, import depuis des fichiers `.ini`
- **Straight Bloom** : balles de sniper droites
- **Import / Export** des données : paramètres client, profils, CurveTables, Straight Bloom
- **Autres** : playlist/points Arena (22.40 et moins), classement Arena, configuration du jeu (Rufus / niveau de l'eau / tempête d'eau), profils cosmétiques personnalisés
- **Langue** : français (par défaut) ou anglais — option « Langue » dans le menu, sauvegardée dans `config/config.ini`

### Utiliser le .exe (Windows)

1. Va dans l'onglet **Releases** du dépôt et télécharge `Revive-Backend-v1.0.0-win-x64.zip`.
2. Extrais le zip (garde les dossiers `static`, `responses`, `public` et `config` **à côté** du `.exe`).
3. Lance `Revive-Backend.exe`.

Le .exe est généré automatiquement par GitHub Actions à chaque push sur `main` (onglet **Actions** → artifacts `Revive-Backend-win-x64`).

### Lancer depuis le code source

```bash
bun install
bun run start
```

### Compiler le .exe soi-même

```bash
bun run build:win   # génère dist/Revive-Backend.exe
```

### Se connecter au backend

Dans le launcher Revive, indique l'adresse du backend (`http://127.0.0.1:3551` en local).

> [!WARNING]
> Aucune responsabilité n'est acceptée en cas de mauvaise utilisation de ce programme. Epic Games interdit les cosmétiques non achetés dans la boutique officielle sur les serveurs privés (EULA).

---

## 🇬🇧 English

**Revive Backend** is the backend of the **Revive** launcher (OGFN / OG Fortnite). It is a fork of **ATLAS Backend** with a console interface in Revive's colors, available in **French** and **English**.

### Features

- **CurveTables**: toggle, editor, import from `.ini` files
- **Straight Bloom**: straight sniper bullets
- **Import / Export** of data: client settings, profiles, CurveTables, Straight Bloom
- **Other**: Arena playlist/points (22.40 and under), Arena leaderboard, game configuration (Rufus / water level / water storm), custom cosmetic profiles
- **Language**: French (default) or English — "Language" option in the menu, saved in `config/config.ini`

### Using the .exe (Windows)

1. Open the repository's **Releases** tab and download `Revive-Backend-v1.0.0-win-x64.zip`.
2. Extract the zip (keep the `static`, `responses`, `public` and `config` folders **next to** the `.exe`).
3. Run `Revive-Backend.exe`.

The .exe is built automatically by GitHub Actions on every push to `main` (**Actions** tab → `Revive-Backend-win-x64` artifacts).

### Run from source

```bash
bun install
bun run start
```

### Build the .exe yourself

```bash
bun run build:win   # outputs dist/Revive-Backend.exe
```

### Connecting

In the Revive launcher, set the backend address (`http://127.0.0.1:3551` locally).

> [!WARNING]
> We do not accept any liability for the misuse of this program. Epic Games prohibits cosmetics not bought from the official item shop on private servers (EULA).

---

## Credits

- [cipherfps](https://github.com/cipherfps) — **ATLAS Backend**, the project Revive Backend is forked from
- [andr1ww](https://github.com/andr1ww) — ATLAS is a fork of [Nexa](https://github.com/andr1ww/Nexa)
- [Ralzify](https://github.com/Ralzify) — CurveTable and Straight Bloom code from [FortBackend](https://github.com/Ralzify/FortBackend)
- [Lawin](https://github.com/Lawin0129) — references and code

Revive · [Discord](https://discord.gg/3cfWYbxDy) · [GitHub @tggffoff](https://github.com/tggffoff)
