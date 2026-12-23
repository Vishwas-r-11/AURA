# Aura: AI Desk Companion

Aura is a voice-controlled desk companion built on ESP32 boards. It listens for its name, answers out loud, looks through a camera and shows animated eyes on a small OLED.

## Features

- On-device wake word (“Aura”) using ESP-SR
- Voice conversations: Groq Whisper (speech to text), a Qwen model on Groq (replies), Wit.ai (speech)
- Visual questions such as “What am I holding?”
- Animated eyes and a talking face
- Touch button to switch between eyes, battery and clock
- App control: typed prompts, timers, voice selection, moods and live video
- WiFi setup from the app, with no network details in the code

## Hardware

| Part | Purpose |
|---|---|
| ESP32-S3 board with PSRAM | Main controller |
| AI-Thinker ESP32-CAM | Camera |
| SH1106 128×64 OLED (I2C) | Eyes and screens |
| INMP441 | Microphone |
| MAX98357A + speaker | Audio output |
| TTP223 | Touch button |
| MAX17048 | Battery gauge |

## Wiring (main board)

| Signal | GPIO |
|---|---|
| Camera UART TX / RX | 18 / 17 |
| OLED SDA / SCL (shared with MAX17048) | 15 / 7 |
| Mic SCK / WS / SD | 8 / 3 / 46 |
| Speaker LRC / BCLK / DIN | 4 / 5 / 6 |
| Touch output | 10 |

Connect the main board’s GPIO 17 (RX) to the camera’s TX, GPIO 18 (TX) to the camera’s RX, and join the grounds.

## Software requirements

- Arduino framework for ESP32 (core 3.x), for example through PlatformIO
- Libraries: ArduinoJson, Adafruit GFX, Adafruit SH110X, FluxGarage RoboEyes, WebSockets (`WebSocketsServer`), a Base64 library
- An ESP-SR English MultiNet model flashed to a partition named `model`
- API keys from [Groq](https://console.groq.com) and [Wit.ai](https://wit.ai)

## Setup

1. Create a `secrets.h` file for the main board and add it to `.gitignore`:

   ```cpp
   #define GROQ_API_KEY "your-groq-key"
   #define WIT_TOKEN    "your-wit-token"
   ```

2. Flash the camera firmware to the ESP32-CAM.
3. Flash the main firmware and the speech model to the ESP32-S3.
4. On first boot, join the `Aura-Setup` hotspot (password: `SETUP_AP_PASS` in the code).
5. Open the app and send your 2.4 GHz WiFi details. They are saved on the board.

To forget the saved WiFi, hold the touch button for 5 seconds.

## Network interface

| Service | Address |
|---|---|
| WebSocket control | `ws://aura-s3.local:81` |
| MJPEG video | `http://aura-s3.local:82/stream` |

The companion app is not covered by this README.

## Known limitations

- The camera firmware does not yet read commands from the main board, so “follow me” and manual movement have no effect with it.
- HD frames over a 460800 baud serial link give a low video frame rate.
- HTTPS certificates are not verified.
- The WebSocket and video stream have no authentication, so use Aura only on a trusted network.
- WiFi credentials are stored unencrypted in flash.
