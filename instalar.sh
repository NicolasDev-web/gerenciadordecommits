#!/usr/bin/env bash
# Instalador do Meu GitHub Desktop para Debian 12.
# Uso: bash instalar.sh   (rode dentro da pasta do projeto)
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

echo "==> Verificando dependências do sistema (git, nodejs, npm)…"
FALTANDO=()
command -v git  >/dev/null 2>&1 || FALTANDO+=(git)
command -v node >/dev/null 2>&1 || FALTANDO+=(nodejs)
command -v npm  >/dev/null 2>&1 || FALTANDO+=(npm)
if [ ${#FALTANDO[@]} -gt 0 ]; then
  echo "    Instalando: ${FALTANDO[*]} (vai pedir sua senha de sudo)"
  sudo apt update
  sudo apt install -y "${FALTANDO[@]}"
fi

echo "==> Instalando o Electron e as bibliotecas do app (npm install)…"
npm install --no-fund --no-audit

# Versões novas do npm/Node podem não baixar o Electron sozinhas.
# Se o binário não veio, baixa direto do GitHub e descompacta.
EL="$DIR/node_modules/electron"
if [ ! -x "$EL/dist/electron" ]; then
  echo "==> Baixando o Electron direto do GitHub…"
  VER="$(node -p "require('$EL/package.json').version")"
  case "$(uname -m)" in
    x86_64) ARCH=x64 ;; aarch64) ARCH=arm64 ;; armv7l) ARCH=armv7l ;; *) ARCH=x64 ;;
  esac
  command -v unzip >/dev/null 2>&1 || sudo apt install -y unzip
  command -v curl  >/dev/null 2>&1 || sudo apt install -y curl
  TMPZIP="$(mktemp --suffix=.zip)"
  curl -fL --progress-bar -o "$TMPZIP" "https://github.com/electron/electron/releases/download/v$VER/electron-v$VER-linux-$ARCH.zip"
  rm -rf "$EL/dist"
  mkdir -p "$EL/dist"
  unzip -q "$TMPZIP" -d "$EL/dist"
  rm -f "$TMPZIP"
  printf 'electron' > "$EL/path.txt"
fi
if [ ! -x "$EL/dist/electron" ]; then
  echo "ERRO: não consegui baixar o Electron. Verifique a internet e rode o instalar.sh de novo." >&2
  exit 1
fi

echo "==> Criando atalho no menu de aplicativos…"
mkdir -p "$HOME/.local/share/applications"
cat > "$HOME/.local/share/applications/meu-github-desktop.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Meu GitHub Desktop
Comment=Cliente GitHub personalizado
Exec="$DIR/node_modules/electron/dist/electron" "$DIR" %U
Icon=$DIR/assets/icon.png
Terminal=false
Categories=Development;RevisionControl;
EOF
update-desktop-database "$HOME/.local/share/applications" >/dev/null 2>&1 || true

# Comando "meu-github" no terminal
mkdir -p "$HOME/.local/bin"
cat > "$HOME/.local/bin/meu-github" <<EOF
#!/usr/bin/env bash
exec "$DIR/node_modules/electron/dist/electron" "$DIR" "\$@" >/dev/null 2>&1 &
EOF
chmod +x "$HOME/.local/bin/meu-github"

echo
echo "Pronto! Abra pelo menu de aplicativos (\"Meu GitHub Desktop\")"
echo "ou rode no terminal:  meu-github   (ou: npm start, dentro desta pasta)"
