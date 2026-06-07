# Air Hockey Arcade

Protótipo de jogo Air Hockey digital em canvas, otimizado para iPhone em modo horizontal.

## Comandos

```bash
npm install
npm test
npm run build
npm run start -- --port 5174
```

## Funcionalidades

- Modo dois jogadores no mesmo dispositivo com multitouch.
- Modo treino com IA simples e dificuldades fácil/médio/difícil.
- Full screen, landscape e PWA manifest.
- Física circular com baixo atrito, limite de velocidade, balizas e reinício após golo.
- Progressão por níveis a cada 3 golos, com peça maior e impacto mais forte.
- Sons via Web Audio e vibração via `navigator.vibrate` quando suportado.
