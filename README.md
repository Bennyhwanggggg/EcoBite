# EcoBite

EcoBite is an interactive 3D world simulation game designed to help players understand the interconnected relationship between human dietary choices and the natural ecosystem.

Through a dynamic, evolving virtual world, players can explore how different food consumption patterns influence food chains, wildlife populations, biodiversity, land use, natural resources, and environmental sustainability.

The simulation brings ecological processes to life, visualising both the direct and indirect consequences of dietary decisions. As players change their eating habits, the surrounding ecosystem responds and evolves, demonstrating how individual choices can create cascading effects throughout the natural world.

By combining immersive gameplay, ecological simulation, and interactive learning, EcoBite aims to make complex environmental concepts more accessible, engaging, and intuitive.

## Mobile

The playable client lives in [`mobile/`](./mobile/) — an Expo app that hosts a Three.js world (see `mobile/README.md` for architecture).

How the Expo shell, on-device meal recognition, Three.js world, autosave, tests, Mobile CI, and Terraform scaffold fit together: [`docs/tech-stack.md`](./docs/tech-stack.md).

### Local start

Prerequisites:

- Node.js with npm.
- To open the mobile app, use either Expo Go on an iOS/Android device, an Android emulator, or the iOS Simulator on macOS with Xcode installed.

From a fresh clone, run one command from the repo root:

```bash
npm start
```

The command installs `mobile/` dependencies when they are missing, builds the embedded Three.js world, and starts Expo/Metro for the mobile app. Scan the Expo QR code with Expo Go, or press the Expo CLI shortcuts to open an available Android emulator or iOS Simulator.

A physical Android phone or iPhone connected to this Mac uses [Physical phones on a Mac](./docs/development.md#physical-phones-on-a-mac): a USB debug build, or Expo Go on the same Wi-Fi. `npm start -- --localhost` from `mobile/` only reaches this Mac and the simulator.

EcoBite is mobile-only. Any browser URL printed by Expo is a development-tooling surface, not the product client.

See [`docs/development.md`](./docs/development.md) for component-specific local development, testing, and backend/API/env-var status.
