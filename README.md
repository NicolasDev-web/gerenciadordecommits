# Meu GitHub Desktop

Um cliente GitHub com cara de GitHub Desktop, feito para rodar no **Debian 12**. Tudo roda no seu computador: o app usa o `git` instalado na máquina e só conversa com o próprio GitHub (api.github.com e github.com). Não há nenhum servidor intermediário.

## O que ele faz

- **Login com token do GitHub** (ou reaproveitando o login do GitHub CLI `gh`). O token fica só no seu computador, criptografado pelo chaveiro do sistema quando ele existe.
- **Clonar seus repositórios** do GitHub (pessoais, de organizações e onde você é colaborador), com busca.
- **Adicionar uma pasta local** que já é um repositório git.
- **Trocar de projeto rápido**: botão "Repositório atual" no topo, `Ctrl+T` com filtro, ou `Ctrl+1` … `Ctrl+9` para os primeiros da lista.
- **Abrir o projeto no VS Code** com um clique (`Ctrl+Shift+A`). Funciona com VS Code instalado por `.deb`, snap, flatpak ou VSCodium.
- **Alterações**: lista de arquivos modificados/novos/apagados, diff colorido, marcar e desmarcar arquivos, resumo + descrição e **Commit**. Botão direito em um arquivo descarta a alteração.
- **Push / Pull / Fetch** pelo botão do topo, que muda conforme a situação (publicar branch, enviar ↑, puxar ↓). Opção "fazer push logo depois do commit".
- **Branches**: trocar, criar e baixar branches do remoto (`Ctrl+B`).
- **Histórico**: lista dos commits com o diff de cada um.
- **README**: editor com pré-visualização ao vivo, e botões *Salvar*, *Salvar e fazer commit* e *Salvar, commit e push*. Se o projeto não tem README, ele cria um.
- Extras no menu `⋯`: abrir a pasta, abrir um terminal na pasta, ver no GitHub.

## Visual: temas, arte e animações

O app tem uma identidade de **jornalismo de dados**: papel de jornal e tinta preta, manchetes pesadas e condensadas, um único vermelho de destaque, retícula de meio-tom e infográficos em colagem (histograma, dispersão, grafo de commits, rede de colaboração, terminal). Toda a arte é SVG desenhado à mão dentro do próprio app (`src/renderer/art.js`), sem nada baixado da internet, e as fontes são as do sistema (Liberation, DejaVu ou Noto).

**Tema claro e escuro.** O botão de sol/lua na barra do topo (e no canto da tela de login) troca o tema. Por padrão o app segue o tema do sistema; depois que você escolhe, a escolha fica guardada. Atalho: `Ctrl+Shift+L`.

**Arte de fundo** (tela de login e telas vazias), escolhida no menu `⋯`:

- **Tema da arte:** *Malcolm X* ("By any means necessary"), *Fortaleza* (o mapa da cidade, com o Guajeru marcado) ou *Guajeru* (o mapa do bairro).
- **Estilo:** *Colagem* (padrão) e *Sutil* montam a cena no tamanho da janela, com estrelas e rasgos de papel e o recorte do tema. No Malcolm X o fundo são curvas de nível; nos mapas, as ruas de verdade. *Pôster* e *Adesivo* são as versões prontas em `assets/`. *Desligada* tira a arte.

Os mapas vêm do OpenStreetMap (© colaboradores do OpenStreetMap, licença ODbL). Eles são baixados uma vez e ficam guardados no projeto: o app não acessa a internet para desenhá-los. Para gerar de novo (por exemplo, depois de atualizar os dados):

```bash
node tools/mapas/gerar.mjs --baixar   # baixa do Overpass e gera
node tools/mapas/gerar.mjs            # só gera, com os dados já baixados
```

Isso recria `assets/arte-fortaleza*.svg`, `assets/arte-guajeru*.svg` e `src/renderer/mapas/*.js`.

**Animações de retorno** (curtas, menos de 2 segundos, não bloqueiam nada e somem sozinhas):

| Quando | O que aparece |
| --- | --- |
| Commit feito (inclusive o do README) | Um novo ponto entra no gráfico do histórico e um carimbo "COMMIT" bate no papel. |
| Abrir no VS Code deu certo | Uma janelinha de editor com as linhas de código sendo digitadas. |
| Push concluído | Pacotes de dados correm do computador até o servidor (origin) e aparece o ✓. |

Se o sistema estiver com "reduzir movimento" ligado, as animações viram só um cartão que aparece e some, sem movimento.

## Instalação no Debian 12

1. Baixe e descompacte a pasta `meu-github-desktop` onde quiser (por exemplo `~/Apps/meu-github-desktop`).
2. Abra um terminal nessa pasta e rode:

   ```bash
   bash instalar.sh
   ```

   O script instala `git`, `nodejs` e `npm` pelo `apt` se faltar algum, baixa o Electron com `npm install`, cria o atalho **Meu GitHub Desktop** no menu de aplicativos e o comando `meu-github` no terminal.

3. Abra o app pelo menu de aplicativos (ou `meu-github`, ou `npm start` dentro da pasta).

Se preferir fazer à mão:

```bash
sudo apt install git nodejs npm
cd ~/Apps/meu-github-desktop
npm install
npm start
```

### VS Code

Se ainda não tem: baixe o `.deb` em https://code.visualstudio.com e instale com `sudo apt install ./code_*.deb`. O app procura, nesta ordem, `code`, `codium`, `/usr/share/code/bin/code`, `/snap/bin/code` e o flatpak `com.visualstudio.code`.

## Primeiro acesso: criar o token

1. Na tela de login clique em **Criar token no GitHub** (abre a página já com as permissões marcadas: `repo` e `read:org`).
2. Escolha uma validade, clique em **Generate token** e copie o código `ghp_…`.
3. Cole no app e clique em **Entrar**.

Alternativa: se você já usa o GitHub CLI (`sudo apt install gh` e `gh auth login`), clique em **Usar o login do GitHub CLI (gh)**.

O token é usado para listar seus repositórios e para clonar, fazer pull e push por HTTPS. Ele é passado ao git só durante o comando (não fica gravado na URL do repositório nem no `.git/config`).

Se o git não tiver nome/e-mail configurados, o app configura no repositório o seu nome do GitHub e o e-mail privado `ID+login@users.noreply.github.com`, para os commits aparecerem no seu perfil.

## Atalhos

| Atalho | Ação |
| --- | --- |
| `Ctrl+T` | Trocar de repositório |
| `Ctrl+1` … `Ctrl+9` | Ir direto para o repositório 1 a 9 da lista |
| `Ctrl+B` | Trocar/criar branch |
| `Ctrl+O` | Clonar repositório |
| `Ctrl+Shift+A` | Abrir no VS Code |
| `Ctrl+Enter` | Commit (na aba Alterações) |
| `Ctrl+P` / `Ctrl+Shift+P` | Push / Pull |
| `Ctrl+S` | Salvar README (na aba README) |
| `Ctrl+R` | Atualizar a lista de alterações |
| `Ctrl+Shift+L` | Trocar o tema (claro / escuro / seguir o sistema) |
| `Ctrl+Shift+I` | Ferramentas de desenvolvedor (para depurar) |

## Onde ficam os dados

- Configurações e lista de repositórios: `~/.config/Meu GitHub Desktop/config.json`
- Repositórios clonados: `~/GitHub` (dá para mudar na janela de clone)

Para "deslogar", use o menu do avatar → **Sair**. Para desinstalar, apague a pasta do app, `~/.config/Meu GitHub Desktop`, `~/.local/share/applications/meu-github-desktop.desktop` e `~/.local/bin/meu-github`.

## Problemas comuns

- **O app não abre e fala de "sandbox"**: rode `meu-github` pelo terminal para ver o erro. Em último caso, inicie com `npm start -- --no-sandbox`.
- **"Authentication failed" no push**: o token expirou ou não tem a permissão `repo`. Saia e entre de novo com um token novo.
- **Pull com conflito**: o app faz um merge normal; se houver conflito, os arquivos aparecem na aba Alterações. Resolva no VS Code e faça o commit.

## Estrutura do código

```
src/main.js            processo principal: janela, git, API do GitHub, config
src/preload.js         ponte segura entre a interface e o processo principal
src/renderer/          interface (HTML, CSS e JavaScript puro)
  theme.js             tema claro/escuro
  art.js               ilustrações e animações (SVG)
assets/icon.png        ícone
instalar.sh            instalador para Debian
```

Feito em Electron + JavaScript puro, sem framework, para ser fácil de personalizar.
