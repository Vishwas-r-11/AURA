#include <ESPmDNS.h>
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include "driver/i2s_std.h"
#include <cmath>
#include <ctime>
#include <sys/time.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SH110X.h>
#include <Base64.h>
#include <FluxGarage_RoboEyes.h>
#include <WebSocketsServer.h>

#include "esp_afe_sr_models.h"
#include "esp_mn_iface.h"
#include "esp_mn_models.h"
#include "esp_mn_speech_commands.h"
#include "model_path.h"

// ---------------- CREDENTIALS & AI CONFIG ----------------
// WiFi is no longer hardcoded: it is entered from the app and saved in flash (NVS).
#define SETUP_AP_SSID        "Aura-Setup"
#define SETUP_AP_PASS        "aura1234"      // must be 8+ characters
#define FORGET_BUTTON_PIN    0               // hold BOOT for 5 s while running = forget WiFi
#define FORGET_HOLD_MS       5000UL

const char* groqApiKey       = "Insert Your Groq Api Key Here";   // get from https://console.groq.com
const char* groqWhisperModel = "whisper-large-v3-turbo";
const char* groqLlmModel     = "qwen/qwen3.8-27b";

const char* witToken         = "Insert Your Wit Token Here";       // get from https://wit.ai/apps
String witVoice             = "Rubie";   // Voices: Rebecca, Rubie, Remi, Charlie, Colin, Cooper (set from the app)
const char* witStyle         = "default";
const int   witSpeed         = 95;
const int   witPitch         = 100;

// ---------------- HARDWARE PINS ----------------
#define CAM_SERIAL_TX        18
#define CAM_SERIAL_RX        17
HardwareSerial CamSerial(1);

#define OLED_SDA             15
#define OLED_SCL             7
#define TOUCH_PIN            10   // TTP223 OUT pin (active HIGH) - change if this GPIO is taken
#define MAX17048_ADDR        0x36 // fuel gauge I2C address
#define MAX17048_VEMPTY      3000 // mV treated as 0 %
#define MAX17048_VFULL       3900 // mV treated as 100 %
#define SCREEN_WIDTH         128
#define SCREEN_HEIGHT        64
#define OLED_RESET           -1
Adafruit_SH1106G display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, OLED_RESET);
RoboEyes<Adafruit_SH1106G> roboEyes(display);

#define I2S_MIC_PORT         I2S_NUM_1
#define I2S_MIC_SCK          8
#define I2S_MIC_WS           3
#define I2S_MIC_SD           46
#define MIC_SAMPLE_RATE      16000
#define MIC_GAIN_MULT        2
#define MAX_RECORD_SECS      10
#define RECORD_BUF_SIZE      (MIC_SAMPLE_RATE * sizeof(int16_t) * MAX_RECORD_SECS)

#define I2S_SPK_PORT         I2S_NUM_0
#define I2S_SPK_LRC          4
#define I2S_SPK_BCLK         5
#define I2S_SPK_DIN          6
#define SPK_SAMPLE_RATE      24000
#define STREAM_RING_BUF_SZ   (128 * 1024)
#define STREAM_PREBUF_BYTES  12288

// ---------------- 5-STAGE AUDIO DSP ----------------
#define COMP_THRESHOLD       18000.0f
#define COMP_RATIO           2.5f
#define COMP_ATTACK_MS       5.0f
#define COMP_RELEASE_MS      80.0f
#define STREAM_GAIN          1.0f
#define DC_BLOCKER_R         0.995f
#define LIMIT_THRESH         26000.0f
#define LIMIT_MAX            31500.0f

// ---------------- GLOBALS ----------------
uint8_t* recordingBuffer = nullptr;
size_t   recordedAudioSize = 0;
i2s_chan_handle_t rx_handle = NULL;
i2s_chan_handle_t tx_handle = NULL;

srmodel_list_t *models = NULL;
esp_mn_iface_t *multinet = NULL;
model_iface_data_t *model_data_mn = NULL;
int mn_chunksize = 512;
bool wakeNetReady = false;
volatile bool pipelineActive = false;
volatile bool wakeTriggered = false;

WebSocketsServer webSocket(81);
#include <WiFiServer.h>
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
WiFiServer streamServer(82);          // live MJPEG video for the app: http://<ip>:82/stream
volatile bool appStreamCam = false;
volatile bool appTriggerListen = false;

// Guards the OLED + I2C bus. The eyes animation now runs in its own task, so every
// other piece of code that draws or reads I2C takes this lock first.
static SemaphoreHandle_t displayMutex = nullptr;
struct DisplayLock {
    bool ok;
    explicit DisplayLock(uint32_t ms) { ok = displayMutex && xSemaphoreTake(displayMutex, pdMS_TO_TICKS(ms)) == pdTRUE; }
    ~DisplayLock() { if (ok) xSemaphoreGive(displayMutex); }
};
String appTextPrompt = "";
unsigned long lastCamPushMs = 0;
unsigned long customOledUntilMs = 0;
bool appTimerActive = false;

String g_ttsText = "";
volatile size_t g_audioSamplesPlayed = 0;
volatile bool g_ttsActive = false;

// ---------------- CLOCK / TIME SYNC ----------------
static volatile bool timeSynced = false;
static volatile bool ntpConfigured = false;

static void applyTimezoneIST() {
    setenv("TZ", "IST-5:30", 1);
    tzset();
}

static void startNtpSync() {
    if (WiFi.status() != WL_CONNECTED) return;
    applyTimezoneIST();
    configTzTime("IST-5:30", "pool.ntp.org", "time.nist.gov", "time.google.com");
    ntpConfigured = true;
}

static bool hasValidClock() {
    time_t now = time(nullptr);
    return now > 1700000000;
}

static void syncClockFromEpoch(int64_t epochSec) {
    if (epochSec <= 1700000000LL) return;
    struct timeval tv = { .tv_sec = (time_t)epochSec, .tv_usec = 0 };
    settimeofday(&tv, nullptr);
    applyTimezoneIST();
    timeSynced = true;
}

static String formatCurrentTimeSpoken() {
    if (!hasValidClock()) return "";
    struct tm ti;
    time_t now = time(nullptr);
    localtime_r(&now, &ti);
    char buf[32];
    strftime(buf, sizeof(buf), "%I:%M %p", &ti);
    return String(buf);
}

static String formatCurrentDateSpoken() {
    if (!hasValidClock()) return "";
    struct tm ti;
    time_t now = time(nullptr);
    localtime_r(&now, &ti);
    char buf[64];
    strftime(buf, sizeof(buf), "%A, %B %d, %Y", &ti);
    return String(buf);
}

static void displayDateTimeOnOled(const String& dateStr, const String& timeStr) {
    display.clearDisplay();
    display.setTextColor(SH110X_WHITE);
    display.setTextSize(1);
    display.setCursor(0, 4);
    display.println(F("DATE & TIME"));
    display.drawFastHLine(0, 16, SCREEN_WIDTH, SH110X_WHITE);
    display.setTextSize(2);
    display.setCursor(4, 24);
    display.println(timeStr.substring(0, 10));
    display.setTextSize(1);
    display.setCursor(4, 50);
    display.println(dateStr.substring(0, 21));
    display.display();
    customOledUntilMs = millis() + 5000UL;
}

// Phone-aware getters (defined further below, after the phone clock variables)
static String phoneAwareTime();        // e.g. "10:45 PM"  (from the phone app)
static String phoneAwareDate();        // e.g. "Friday, December 18, 2026"
static String phoneAwareDateShort();   // e.g. "Fri, 18 Dec 2026" (fits the OLED)

static bool tryAnswerDateTimeQuery(const String& q, String& outAnswer) {
    String s = q; s.toLowerCase(); s.trim();
    bool asksTime = (s.indexOf("what time") >= 0 || s.indexOf("current time") >= 0 ||
                     s.indexOf("time is it") >= 0 || s.indexOf("time now") >= 0 ||
                     s.indexOf("the time") >= 0 || s.indexOf("time please") >= 0 ||
                     s.indexOf("clock") >= 0);
    bool asksDate = (s.indexOf("date") >= 0 || s.indexOf("what day") >= 0 ||
                     s.indexOf("which day") >= 0 || s.indexOf("day is it") >= 0 ||
                     s.indexOf("day today") >= 0 || s.indexOf("today's day") >= 0);
    if (s.indexOf("update") >= 0 && !asksTime) asksDate = false;   // "update" contains "date"
    if (!asksTime && !asksDate) return false;

    String tStr = phoneAwareTime();
    String dStr = phoneAwareDate();
    if (tStr.length() == 0 && dStr.length() == 0) {
        outAnswer = "I haven't received the current date and time yet.";
        return true;
    }
    if (asksTime && asksDate) outAnswer = "It is " + tStr + " on " + dStr + ".";
    else if (asksDate) outAnswer = "Today is " + dStr + ".";
    else outAnswer = "The time is " + tStr + ".";
    return true;
}

// ---------------- BATTERY / TIME / SCREEN-TOGGLE STATE ----------------
static float g_batteryPercent = 0.0f;   // from the MAX17048
static float g_batteryVoltage = 0.0f;
static String g_phoneTime = "";
static String g_phoneDate = "";         // date string from the phone app (shown under the time)         // last time string received from the phone app

// Touch sensor cycles the screen: eyes -> battery -> time -> eyes ...
enum DisplayMode { MODE_EYES, MODE_BATTERY, MODE_TIME };
static volatile DisplayMode g_displayMode = MODE_EYES;
static uint32_t g_lastScreenDrawMs = 0;

// Clock: set from the phone's time_sync, then ticks locally with millis()
static volatile bool     g_clockValid = false;
static volatile uint32_t g_clockBaseSecs = 0;   // seconds since midnight at sync time
static volatile uint32_t g_clockBaseMs = 0;     // millis() at sync time

// ---- Phone-aware date/time (what the app sent is what Aura says and shows) ----
static String phoneAwareTime() {
    if (g_clockValid) {
        uint32_t secs = (g_clockBaseSecs + (millis() - g_clockBaseMs) / 1000UL) % 86400UL;
        int h = (int)(secs / 3600), m = (int)((secs / 60) % 60);
        int h12 = h % 12; if (h12 == 0) h12 = 12;
        char buf[16];
        snprintf(buf, sizeof(buf), "%d:%02d %s", h12, m, h >= 12 ? "PM" : "AM");
        return String(buf);
    }
    return formatCurrentTimeSpoken();   // fallback: epoch/NTP clock
}

// true when the phone's date string is still valid (no midnight passed since sync)
static bool phoneDateStillValid() {
    if (g_phoneDate.length() == 0 || !g_clockValid) return false;
    uint32_t elapsed = (millis() - g_clockBaseMs) / 1000UL;
    return (g_clockBaseSecs + elapsed) < 86400UL;
}

// Parses the phone date when it is "YYYY-MM-DD" (what the app's datetime message sends)
static bool phoneDateToTm(struct tm& ti) {
    int y = 0, m = 0, d = 0;
    if (sscanf(g_phoneDate.c_str(), "%d-%d-%d", &y, &m, &d) != 3) return false;
    if (y < 2000 || m < 1 || m > 12 || d < 1 || d > 31) return false;
    memset(&ti, 0, sizeof(ti));
    ti.tm_year = y - 1900; ti.tm_mon = m - 1; ti.tm_mday = d; ti.tm_hour = 12;
    mktime(&ti);   // fills in the weekday
    return true;
}

static String phoneAwareDate() {
    if (phoneDateStillValid()) {
        struct tm ti;
        if (phoneDateToTm(ti)) { char buf[64]; strftime(buf, sizeof(buf), "%A, %B %d, %Y", &ti); return String(buf); }
        return g_phoneDate;
    }
    return formatCurrentDateSpoken();   // fallback: epoch/NTP clock
}

static String phoneAwareDateShort() {
    if (phoneDateStillValid()) {
        struct tm ti;
        if (phoneDateToTm(ti)) { char buf[32]; strftime(buf, sizeof(buf), "%a, %d %b %Y", &ti); return String(buf); }
        return g_phoneDate;
    }
    if (hasValidClock()) {
        struct tm ti; time_t now = time(nullptr); localtime_r(&now, &ti);
        char buf[32]; strftime(buf, sizeof(buf), "%a, %d %b %Y", &ti);
        return String(buf);
    }
    return "";
}

#define SHOW_FACE_DURING_CHAT 1
static bool g_following = false;
volatile float g_mouthLevel = 0.0f;
void drawFace(float mouthLevel);
void updateScrollingOLED(const String& fullText, size_t charIndex);

bool wifiConnected = false;
unsigned long lastWiFiCheck = 0;
const unsigned long WIFI_RETRY_INTERVAL = 10000;

// ---------------- WIFI PROVISIONING STATE ----------------
Preferences prefs;
String savedSsid = "", savedPass = "";
volatile bool apMode = false;                 // true while the "Aura-Setup" hotspot is up
String pendingSsid = "", pendingPass = "";
volatile bool pendingConnect = false;         // set by the WebSocket, handled in loop()
static String g_scanJson = "";
static bool servicesStarted = false;

static void loadCreds() {
    prefs.begin("wifi", true);
    savedSsid = prefs.getString("ssid", "");
    savedPass = prefs.getString("pass", "");
    prefs.end();
}

static void saveCreds(const String& s, const String& p) {
    prefs.begin("wifi", false);
    prefs.putString("ssid", s);
    prefs.putString("pass", p);
    prefs.end();
}

static void clearCreds() {
    prefs.begin("wifi", false);
    prefs.clear();
    prefs.end();
}

// Scans nearby 2.4 GHz networks and caches the result as JSON for the app
static void doScan() {
    int n = WiFi.scanNetworks(false, false);
    JsonDocument doc;
    doc["type"] = "wifi_list";
    JsonArray arr = doc["networks"].to<JsonArray>();
    for (int i = 0; i < n; i++) {
        String s = WiFi.SSID(i);
        if (s.length() == 0) continue;
        bool dup = false;
        for (JsonObject o : arr) { if (o["ssid"] == s) { dup = true; break; } }
        if (dup) continue;
        JsonObject o = arr.add<JsonObject>();
        o["ssid"] = s;
        o["rssi"] = WiFi.RSSI(i);
        o["secure"] = (WiFi.encryptionType(i) != WIFI_AUTH_OPEN);
    }
    WiFi.scanDelete();
    g_scanJson = "";
    serializeJson(doc, g_scanJson);
}

// ---------------- ROBO EYES STATE ----------------
enum EyeState { EYES_AWAKE, EYES_SCANNING, EYES_SLEEP };
#define SCAN_DURATION_MS 30000UL
static EyeState eyeState = EYES_AWAKE;
static uint32_t lastActivityMs = 0, scanStartMs = 0, lastScanStepMs = 0;
static int scanPhase = 0;

static void eyesAwake() {
    roboEyes.open();
    roboEyes.setMood(DEFAULT);
    roboEyes.setPosition(DEFAULT);
    roboEyes.setAutoblinker(ON, 200, 500);
    roboEyes.setIdleMode(ON, 2, 2);
    roboEyes.setWidth(30, 30);
    roboEyes.setHeight(26, 26);
    eyeState = EYES_AWAKE;
    scanPhase = 0;
}

static void eyesSleep() {
    roboEyes.setIdleMode(OFF, 2, 2);
    roboEyes.setAutoblinker(OFF, 3, 2);
    roboEyes.setPosition(DEFAULT);
    roboEyes.setMood(TIRED);
    roboEyes.close();
    eyeState = EYES_SLEEP;
    Serial.println("[EYES] Sleeping. Say 'Aura' to wake me.");
}

static void eyesLookAround() {
    switch (scanPhase) {
        case 0: roboEyes.setPosition(N); break;
        case 1: roboEyes.setPosition(W); break;
        case 2: roboEyes.setPosition(N); break;
        case 3: roboEyes.setPosition(E); break;
    }
    scanPhase = (scanPhase + 1) % 4;
}

static void eyesLoop() {
    uint32_t now = millis();
    if (apMode) return;   // keep the setup instructions on the OLED
    if (g_displayMode != MODE_EYES) return;   // battery / time screen is showing
    if (appTimerActive || now < customOledUntilMs) return;
    roboEyes.update();

    if (g_following) {
        lastActivityMs = now;
        if (eyeState != EYES_AWAKE) eyesAwake();
        return;
    }
    if (eyeState == EYES_AWAKE) {
        eyeState = EYES_SCANNING;
        scanStartMs = now;
        lastScanStepMs = 0;
        roboEyes.setIdleMode(ON, 2, 2);
    }
    if (eyeState == EYES_SCANNING) {
        roboEyes.setWidth(30, 30);
        roboEyes.setHeight(26, 26);
        if (now - lastScanStepMs >= 2000UL) {
            lastScanStepMs = now;
            eyesLookAround();
        }
        if (now - scanStartMs >= SCAN_DURATION_MS) eyesSleep();
    }
}

static void eyesOnWake() {
    g_displayMode = MODE_EYES;
    appTimerActive = false;
    customOledUntilMs = 0;
    lastActivityMs = millis();
    eyesAwake();
#if SHOW_FACE_DURING_CHAT
    roboEyes.setIdleMode(OFF, 2, 2);
    roboEyes.setAutoblinker(OFF, 3, 2);
    roboEyes.setPosition(DEFAULT);
    drawFace(0.0f);
#endif
}

static void eyesOnConversationDone() {
    lastActivityMs = millis();
    if (eyeState != EYES_SLEEP) {
        roboEyes.setMood(DEFAULT);
        roboEyes.setAutoblinker(ON, 200, 500);
        roboEyes.setIdleMode(ON, 2, 2);
    }
}

void eyesSetup() {
    roboEyes.begin(SCREEN_WIDTH, SCREEN_HEIGHT, 30);
    eyesAwake();
    lastActivityMs = millis();
}

void showIdleScreen() {}

void displayCustomOledText(const String& text) {
    display.clearDisplay();
    display.setTextColor(SH110X_WHITE);
    display.setTextSize(1);
    display.setCursor(0, 0);
    display.println(F("Aura Message:"));
    display.println();
    display.println(text.substring(0, 120));
    display.display();
    customOledUntilMs = millis() + 5000UL;
}

void displayTimerOnOled(const String& timeStr, const String& label) {
    display.clearDisplay();
    display.setTextColor(SH110X_WHITE);
    display.setTextSize(1);
    display.setCursor(0, 4);
    display.println(label);
    display.drawFastHLine(0, 16, SCREEN_WIDTH, SH110X_WHITE);
    display.setTextSize(3);
    display.setCursor(18, 28);
    display.println(timeStr);
    display.display();
}

// ---------------- MAX17048 FUEL GAUGE (read only) ----------------
static void max17048Read(bool force = false) {
    static unsigned long lastReadMs = 0;
    static unsigned long lastBcastMs = 0;
    if (!force && lastReadMs != 0 && millis() - lastReadMs < 5000UL) return;   // every 5 s
    if (force && lastReadMs != 0 && millis() - lastReadMs < 300UL) return;     // don't hammer I2C
    lastReadMs = millis();

    Wire.beginTransmission(MAX17048_ADDR);
    if (Wire.endTransmission() != 0) return;                                   // gauge not present

    Wire.beginTransmission(MAX17048_ADDR);
    Wire.write(0x02);                                                          // VCELL, 78.125 uV/LSB
    Wire.endTransmission(false);
    Wire.requestFrom((uint8_t)MAX17048_ADDR, (uint8_t)2);
    if (Wire.available() >= 2) {
        uint16_t raw = (Wire.read() << 8) | Wire.read();
        g_batteryVoltage = raw * 78.125e-6f;
    }

    if (g_batteryVoltage > 0.0f) {
        float vMin = MAX17048_VEMPTY / 1000.0f, vMax = MAX17048_VFULL / 1000.0f;
        float rawPct = constrain((g_batteryVoltage - vMin) / (vMax - vMin) * 100.0f, 0.0f, 100.0f);
        static float filteredPct = -1.0f;
        filteredPct = (filteredPct < 0.0f) ? rawPct : 0.8f * filteredPct + 0.2f * rawPct;
        g_batteryPercent = filteredPct;
    }

    if (millis() - lastBcastMs >= 5000UL && !apMode && WiFi.status() == WL_CONNECTED) {
        lastBcastMs = millis();
        JsonDocument doc;
        doc["type"] = "battery_status";
        doc["voltage"] = g_batteryVoltage;
        doc["percent"] = g_batteryPercent;
        String out;
        serializeJson(doc, out);
        webSocket.broadcastTXT(out);
    }
}

// ---------------- TIME + BATTERY SCREENS ----------------
// Parses "HH:MM" or "HH:MM:SS" from the phone and (re)starts the local clock
static void parseClockString(const String& t) {
    int parts[3] = {0, 0, 0};
    int n = 0, start = 0;
    for (int i = 0; i <= (int)t.length(); i++) {
        if (i == (int)t.length() || t[i] == ':') {
            if (n < 3) parts[n++] = t.substring(start, i).toInt();
            start = i + 1;
        }
    }
    if (n < 2 || parts[0] < 0 || parts[0] > 23 || parts[1] < 0 || parts[1] > 59) return;
    int sec = (n == 3) ? constrain(parts[2], 0, 59) : 0;
    g_clockBaseSecs = (uint32_t)(parts[0] * 3600 + parts[1] * 60 + sec);
    g_clockBaseMs = millis();
    g_clockValid = true;
}

static void drawScreenTime() {
    display.clearDisplay();
    display.setTextColor(SH110X_WHITE);
    display.setTextSize(1);
    display.setCursor(0, 0);
    display.print(F("Time"));
    display.drawFastHLine(0, 12, SCREEN_WIDTH, SH110X_WHITE);

    // Time source: phone clock (time_sync / datetime), else the epoch/NTP clock. 12-hour format.
    int hh = -1, mm = 0;
    if (g_clockValid) {
        uint32_t secs = (g_clockBaseSecs + (millis() - g_clockBaseMs) / 1000UL) % 86400UL;
        hh = (int)(secs / 3600); mm = (int)((secs / 60) % 60);
    } else if (hasValidClock()) {
        struct tm ti; time_t now = time(nullptr); localtime_r(&now, &ti);
        hh = ti.tm_hour; mm = ti.tm_min;
    }
    bool haveTime = (hh >= 0);
    char buf[8]; char ap[3] = "";
    if (haveTime) {
        int h12 = hh % 12; if (h12 == 0) h12 = 12;
        snprintf(buf, sizeof(buf), "%d:%02d", h12, mm);
        strcpy(ap, hh >= 12 ? "PM" : "AM");
    } else {
        strcpy(buf, "--:--");
    }
    display.setTextSize(3);
    int16_t x1, y1; uint16_t w, h;
    display.getTextBounds(buf, 0, 0, &x1, &y1, &w, &h);
    int apW = ap[0] ? 16 : 0;                       // 4 px gap + "AM"/"PM" at size 1
    int x0 = (SCREEN_WIDTH - ((int)w + apW)) / 2;
    display.setCursor(x0, 28);
    display.print(buf);
    if (ap[0]) {
        display.setTextSize(1);
        display.setCursor(x0 + (int)w + 4, 44);
        display.print(ap);
    }

    String dateStr = phoneAwareDateShort();
    if (dateStr.length() > 0) {
        display.setTextSize(1);
        int16_t dx, dy; uint16_t dw, dh;
        display.getTextBounds(dateStr.c_str(), 0, 0, &dx, &dy, &dw, &dh);
        display.setCursor((SCREEN_WIDTH - (int)dw) / 2, 56);
        display.print(dateStr);
    }
    if (!haveTime) {
        display.setTextSize(1);
        display.setCursor(0, 56);
        display.print(F("Open the app to sync"));
    }
    display.display();
}

static void drawScreenBattery() {
    display.clearDisplay();
    display.setTextColor(SH110X_WHITE);
    display.setTextSize(1);
    display.setCursor(0, 0);
    display.print(F("Battery"));
    display.drawFastHLine(0, 12, SCREEN_WIDTH, SH110X_WHITE);

    if (g_batteryVoltage <= 0.0f) {
        display.setCursor(0, 28);
        display.print(F("Fuel gauge not found"));
        display.display();
        return;
    }

    int pct = constrain((int)(g_batteryPercent + 0.5f), 0, 100);
    char buf[8];
    snprintf(buf, sizeof(buf), "%d%%", pct);
    display.setTextSize(3);
    int16_t x1, y1; uint16_t w, h;
    display.getTextBounds(buf, 0, 0, &x1, &y1, &w, &h);
    display.setCursor((SCREEN_WIDTH - (int)w) / 2, 18);
    display.print(buf);

    display.drawRect(4, 48, 112, 14, SH110X_WHITE);          // battery bar
    display.fillRect(116, 52, 4, 6, SH110X_WHITE);
    display.fillRect(6, 50, (int)(108 * pct / 100), 10, SH110X_WHITE);

    display.setTextSize(1);
    display.setCursor(92, 0);
    display.printf("%.2fV", g_batteryVoltage);
    display.display();
}

// ---------------- TOUCH SENSOR (TTP223) + SCREEN SWITCHING ----------------
static void cycleDisplayMode() {
    g_displayMode = (DisplayMode)(((int)g_displayMode + 1) % 3);
    customOledUntilMs = 0;
    g_lastScreenDrawMs = 0;                  // force an immediate redraw
    if (g_displayMode == MODE_EYES) {
        lastActivityMs = millis();
        eyesAwake();                         // wake the eyes up again if they were sleeping
    } else if (g_displayMode == MODE_BATTERY) {
        max17048Read(true);                  // fresh reading right now
    }
    static const char* names[] = {"EYES", "BATTERY", "TIME"};
    Serial.printf("[TOUCH] screen -> %s\n", names[(int)g_displayMode]);
}

static void touchLoop() {
    static bool lastState = false;
    static uint32_t lastChangeMs = 0;
    static uint32_t downMs = 0;
    bool s = (digitalRead(TOUCH_PIN) == HIGH);
    if (s == lastState || millis() - lastChangeMs < 60) return;   // debounce
    lastChangeMs = millis();
    lastState = s;
    if (s) { downMs = millis(); return; }                          // touch-down: start timing
    // release: a short tap cycles the screen; a long hold (5 s) is handled by forgetWifiLoop()
    if (millis() - downMs >= FORGET_HOLD_MS) return;
    if (apMode || wakeTriggered || pipelineActive || g_ttsActive || appTimerActive) return;   // setup / conversation / timer
    cycleDisplayMode();
}

static void showOledLines(const char* l1, const String& l2);   // defined below

// Hold the TOUCH sensor for 5 s to forget the saved Wi-Fi and enter setup (pairing) mode
static void forgetWifiLoop() {
    static uint32_t holdStart = 0;
    if (digitalRead(TOUCH_PIN) == HIGH) {
        if (holdStart == 0) holdStart = millis();
        else if (millis() - holdStart >= FORGET_HOLD_MS) {
            Serial.println("[WiFi] Touch held: forgetting saved WiFi");
            clearCreds();
            showOledLines("WiFi forgotten", "Restarting...");
            delay(800);
            ESP.restart();
        }
    } else {
        holdStart = 0;
    }
}

// Redraws the battery / time screen twice a second (the eyes draw themselves in eyesLoop)
static void screenLoop() {
    if (g_displayMode == MODE_EYES || apMode) return;
    if (wakeTriggered || pipelineActive || g_ttsActive || appTimerActive || millis() < customOledUntilMs) return;
    if (g_lastScreenDrawMs != 0 && millis() - g_lastScreenDrawMs < 500UL) return;
    g_lastScreenDrawMs = millis();
    if (g_displayMode == MODE_BATTERY) drawScreenBattery();
    else drawScreenTime();
}

// Plain text screen used for WiFi setup messages
static void showOledLines(const char* l1, const String& l2) {
    display.clearDisplay();
    display.setTextColor(SH110X_WHITE);
    display.setTextSize(1);
    display.setCursor(0, 4);
    display.println(l1);
    display.println();
    display.println(l2);
    display.display();
}

// ---------------- APP TIMER (countdown runs on the S3, shown on the OLED) ----------------
static bool timerRunningS3 = false;
static uint32_t timerEndMs = 0;
static uint32_t lastTimerDrawMs = 0;
static uint32_t timeUpUntilS3 = 0;
static String timerLabelS3 = "TIMER";

// "MM:SS", "HH:MM:SS" or plain seconds -> seconds
static uint32_t parseTimeSecs(const String& t) {
    int parts[3] = {0, 0, 0};
    int n = 0, start = 0;
    for (int i = 0; i <= (int)t.length(); i++) {
        if (i == (int)t.length() || t[i] == ':') {
            if (n < 3) parts[n++] = t.substring(start, i).toInt();
            start = i + 1;
        }
    }
    if (n == 1) return parts[0];
    if (n == 2) return parts[0] * 60 + parts[1];
    if (n == 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
}

static void drawTimeUpOnOled() {
    display.clearDisplay();
    display.setTextColor(SH110X_WHITE);
    display.setTextSize(2);
    display.setCursor(20, 24);
    display.println(F("TIME UP"));
    display.display();
}

// Called from the WebSocket "timer" message: {type:"timer", active, seconds|time, label}
static void handleTimerMessage(JsonDocument& doc) {
    bool active = doc["active"] | false;
    if (!active) {
        timerRunningS3 = false;
        timeUpUntilS3 = 0;
        appTimerActive = false;
        eyesAwake();
        Serial.println("[TIMER] stopped");
        return;
    }
    uint32_t secs = doc["seconds"] | 0;
    if (secs == 0) secs = parseTimeSecs(String(doc["time"] | ""));
    if (secs == 0) { Serial.println("[TIMER] no duration in message"); return; }
    timerLabelS3 = String(doc["label"] | "TIMER");

    // The app may resend the same timer every second: don't restart it unless the length changed
    if (timerRunningS3) {
        int64_t remaining = ((int64_t)timerEndMs - (int64_t)millis()) / 1000;
        if (llabs(remaining - (int64_t)secs) <= 2) return;
    }
    timerRunningS3 = true;
    timeUpUntilS3 = 0;
    timerEndMs = millis() + secs * 1000UL;
    lastTimerDrawMs = 0;
    appTimerActive = true;
    Serial.printf("[TIMER] %u s started\n", (unsigned)secs);
}

// Runs every loop: updates the countdown once a second and shows TIME UP at the end
static void timerTick() {
    uint32_t now = millis();

    if (timerRunningS3) {
        if ((int32_t)(now - timerEndMs) >= 0) {
            timerRunningS3 = false;
            timeUpUntilS3 = now + 10000UL;
            Serial.println("[TIMER] Time up");
            drawTimeUpOnOled();
            appTimerActive = true;
            lastTimerDrawMs = now;
            return;
        }
        if (lastTimerDrawMs == 0 || now - lastTimerDrawMs >= 1000UL) {
            lastTimerDrawMs = now;
            uint32_t rem = (timerEndMs - now) / 1000 + 1;
            char buf[8];
            snprintf(buf, sizeof(buf), "%02u:%02u", (unsigned)(rem / 60), (unsigned)(rem % 60));
            appTimerActive = true;   // keeps the eyes off the OLED while the timer runs
            displayTimerOnOled(String(buf), timerLabelS3);
        }
    } else if (timeUpUntilS3) {
        if ((int32_t)(now - timeUpUntilS3) >= 0) {
            timeUpUntilS3 = 0;
            appTimerActive = false;
            eyesAwake();
        } else if (now - lastTimerDrawMs >= 1000UL) {
            lastTimerDrawMs = now;
            drawTimeUpOnOled();
        }
    }
}

// ---------------- WEBSOCKET BROADCASTS ----------------
void broadcastTranscript(const char* role, const char* mode, const String& text) {
    JsonDocument doc;
    doc["type"] = "transcript";
    doc["role"] = role;
    doc["mode"] = mode;
    doc["text"] = text;
    String out;
    serializeJson(doc, out);
    webSocket.broadcastTXT(out);
}

static bool isValidWitVoice(const String& v) {
    return v == "Rebecca" || v == "Rubie" || v == "Remi" || v == "Charlie" || v == "Colin" || v == "Cooper";
}

static void loadVoiceFromFlash() {
    Preferences vp;
    vp.begin("voice", true);
    String v = vp.getString("name", "Rubie");
    vp.end();
    if (isValidWitVoice(v)) witVoice = v;
}

static void saveVoiceToFlash(const String& v) {
    Preferences vp;
    vp.begin("voice", false);
    vp.putString("name", v);
    vp.end();
}

void broadcastStatus(const char* state) {
    String ip = apMode ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
    JsonDocument doc;
    doc["type"] = "status";
    doc["state"] = state;
    doc["following"] = g_following;
    doc["setupMode"] = (bool)apMode;
    doc["ip"] = ip;
    doc["streamUrl"] = String("http://") + ip + ":82/stream";
    doc["voice"] = witVoice;
    JsonArray vs = doc["voices"].to<JsonArray>();
    for (const char* v : {"Rebecca", "Rubie", "Remi", "Charlie", "Colin", "Cooper"}) vs.add(v);
    String out;
    serializeJson(doc, out);
    webSocket.broadcastTXT(out);
}

// ---------------- ESP32-CAM UART & FOLLOW ----------------
#define CAM_UART_BAUD       460800
#define CAM_MAX_JPEG_BYTES  (400UL * 1024UL)
#define CAM_HEADER_TIMEOUT  15000UL
#define CAM_DATA_TIMEOUT    12000UL

static bool readExactFromCAM(uint8_t* dst, size_t length, uint32_t timeoutMs) {
    size_t received = 0;
    const uint32_t started = millis();
    while (received < length && (uint32_t)(millis() - started) < timeoutMs) {
        int avail = CamSerial.available();
        if (avail > 0) {
            size_t n = min((size_t)avail, length - received);
            received += CamSerial.readBytes(dst + received, n);   // block read, not byte-by-byte
        } else delay(1);
    }
    return received == length;
}

static bool findCAMFrameHeader(uint32_t timeoutMs) {
    const uint8_t magic[4] = { 'F', 'R', 'M', '1' };
    uint8_t matched = 0;
    const uint32_t started = millis();
    while ((uint32_t)(millis() - started) < timeoutMs) {
        int c = CamSerial.read();
        if (c < 0) { delay(1); continue; }
        uint8_t b = (uint8_t)c;
        if (b == magic[matched]) {
            if (++matched == sizeof(magic)) return true;
        } else {
            matched = (b == magic[0]) ? 1 : 0;
        }
    }
    return false;
}

static SemaphoreHandle_t camMutex = nullptr;
static void camLock()   { if (camMutex) xSemaphoreTake(camMutex, portMAX_DELAY); }
static void camUnlock() { if (camMutex) xSemaphoreGive(camMutex); }
static void camSend(char c) { camLock(); CamSerial.write((uint8_t)c); camUnlock(); }

static void camStartFollow() { camSend('F'); g_following = true; Serial.println("[FOLLOW] Start"); }
static void camStopFollow()  { camSend('X'); g_following = false; Serial.println("[FOLLOW] Stop"); }

static bool isStopFollowCommand(String q) {
    q.toLowerCase(); q.trim();
    const char* phrases[] = {"stop following","stop follow","don't follow","do not follow","stop moving","stop the robot","stay here","stay there"};
    for (auto p : phrases) if (q.indexOf(p) >= 0) return true;
    if (q.length() <= 14 && (q.indexOf("stop") >= 0 || q.indexOf("halt") >= 0 || q.indexOf("stay") >= 0 || q.indexOf("freeze") >= 0)) return true;
    return false;
}

static bool isFollowCommand(String q) {
    q.toLowerCase(); q.trim();
    const char* phrases[] = {"follow me","start following","come with me","come follow","come here"};
    for (auto p : phrases) if (q.indexOf(p) >= 0) return true;
    return false;
}

static String captureImageFromCAM_unlocked() {
    if (!findCAMFrameHeader(CAM_HEADER_TIMEOUT)) return "";
    uint8_t lenBytes[4] = {0};
    if (!readExactFromCAM(lenBytes, 4, 2000)) return "";
    uint32_t len = (uint32_t)lenBytes[0] | ((uint32_t)lenBytes[1] << 8) | ((uint32_t)lenBytes[2] << 16) | ((uint32_t)lenBytes[3] << 24);
    if (len < 4 || len > CAM_MAX_JPEG_BYTES) return "";

    uint8_t* jpeg = (uint8_t*)(psramFound() ? ps_malloc(len) : malloc(len));
    if (!jpeg) return "";
    if (!readExactFromCAM(jpeg, len, CAM_DATA_TIMEOUT)) { free(jpeg); return ""; }
    if (jpeg[0] != 0xFF || jpeg[1] != 0xD8 || jpeg[len - 2] != 0xFF || jpeg[len - 1] != 0xD9) { free(jpeg); return ""; }

    String encoded = base64::encode(jpeg, len);
    free(jpeg);
    return encoded;
}

String captureImageFromCAM() {
    camLock();
    String s = captureImageFromCAM_unlocked();
    camUnlock();
    return s;
}

// Reads one complete JPEG for the live stream. Caller frees *out.
static bool grabJpegFrame(uint8_t** out, uint32_t* outLen) {
    bool ok = false;
    camLock();
    if (findCAMFrameHeader(CAM_HEADER_TIMEOUT)) {
        uint8_t lb[4];
        if (readExactFromCAM(lb, 4, 2000)) {
            uint32_t len = (uint32_t)lb[0] | ((uint32_t)lb[1] << 8) | ((uint32_t)lb[2] << 16) | ((uint32_t)lb[3] << 24);
            if (len >= 2000 && len <= CAM_MAX_JPEG_BYTES) {
                uint8_t* j = (uint8_t*)(psramFound() ? ps_malloc(len) : malloc(len));
                if (j) {
                    if (readExactFromCAM(j, len, CAM_DATA_TIMEOUT) &&
                        j[0] == 0xFF && j[1] == 0xD8 && j[len - 2] == 0xFF && j[len - 1] == 0xD9) {
                        *out = j; *outLen = len; ok = true;
                    } else free(j);
                }
            }
        }
    }
    camUnlock();
    return ok;
}

// MJPEG live feed on port 82. Runs while a client is connected and the robot is not following.
void streamTask(void* param) {
    for (;;) {
        WiFiClient c = streamServer.accept();
        if (!c) { vTaskDelay(pdMS_TO_TICKS(20)); continue; }
        uint32_t t0 = millis();
        while (c.connected() && !c.available() && millis() - t0 < 2000) vTaskDelay(pdMS_TO_TICKS(5));
        while (c.available()) c.read();
        if (g_following) {
            c.print("HTTP/1.1 409 Conflict\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nRobot is following. Send stop first.\r\n");
            c.stop(); continue;
        }
        c.print("HTTP/1.1 200 OK\r\nContent-Type: multipart/x-mixed-replace; boundary=frame\r\n"
                "Cache-Control: no-cache\r\nConnection: close\r\n\r\n");
        while (c.connected() && !g_following) {
            uint8_t* buf = nullptr; uint32_t len = 0;
            if (!grabJpegFrame(&buf, &len)) { vTaskDelay(pdMS_TO_TICKS(10)); continue; }
            c.printf("--frame\r\nContent-Type: image/jpeg\r\nContent-Length: %lu\r\n\r\n", (unsigned long)len);
            c.write(buf, len);
            c.print("\r\n");
            free(buf);
            vTaskDelay(pdMS_TO_TICKS(60));   // ~12-15 fps cap; lets eyes, voice and WebSocket breathe
        }
        c.stop();
    }
}

String getGroqVisionResponse(const String& prompt) {
    if (WiFi.status() != WL_CONNECTED || prompt.length() == 0) return "";
    String base64Image = "";
    for (int attempt = 0; attempt < 3 && base64Image.length() == 0; attempt++) base64Image = captureImageFromCAM();
    if (base64Image.length() == 0) return "";

    WiFiClientSecure client; client.setInsecure(); client.setTimeout(30000);
    HTTPClient https;
    if (!https.begin(client, "https://api.groq.com/openai/v1/chat/completions")) return "";
    https.setTimeout(60000);
    https.addHeader("Content-Type", "application/json");
    https.addHeader("Authorization", String("Bearer ") + groqApiKey);

    JsonDocument requestDoc;
    requestDoc["model"] = groqLlmModel;
    requestDoc["temperature"] = 0.2;
    requestDoc["max_tokens"] = 80;
    JsonArray messages = requestDoc["messages"].to<JsonArray>();
    JsonObject sys = messages.add<JsonObject>();
    sys["role"] = "system";
    sys["content"] = "You are Aura, a concise visual assistant. Answer the user's question using the supplied image.";
    JsonObject usr = messages.add<JsonObject>();
    usr["role"] = "user";
    JsonArray content = usr["content"].to<JsonArray>();
    JsonObject tPart = content.add<JsonObject>(); tPart["type"] = "text"; tPart["text"] = prompt;
    JsonObject iPart = content.add<JsonObject>(); iPart["type"] = "image_url";
    iPart["image_url"]["url"] = String("data:image/jpeg;base64,") + base64Image;

    String requestBody; serializeJson(requestDoc, requestBody);
    base64Image = "";

    int httpCode = https.POST((uint8_t*)requestBody.c_str(), requestBody.length());
    String answer = "";
    if (httpCode == HTTP_CODE_OK) {
        JsonDocument rDoc;
        if (!deserializeJson(rDoc, https.getString())) {
            const char* reply = rDoc["choices"][0]["message"]["content"];
            if (reply) { answer = String(reply); answer.trim(); }
        }
    }
    https.end();
    return answer;
}

// ---------------- CONVERSATION HISTORY (RAM SLIDING WINDOW) ----------------
struct ChatMessage { String role; String content; };
#define MAX_HISTORY_MESSAGES 8
ChatMessage chatHistory[MAX_HISTORY_MESSAGES];
int historyCount = 0;
const char* systemPromptText = "You are a voice assistant named Aura. Give only the main answer, in one or two short sentences (under 150 characters). Do not explain, do not add extra details, and do not list options unless asked. Never use markdown, bullets, emojis, asterisks, or thought tags.";

void appendMessage(const String& role, const String& content) {
    if (historyCount == 0) { chatHistory[0] = { role, content }; historyCount = 1; return; }
    if (historyCount < MAX_HISTORY_MESSAGES) { chatHistory[historyCount++] = { role, content }; }
    else {
        for (int i = 1; i < MAX_HISTORY_MESSAGES - 1; i++) chatHistory[i] = chatHistory[i + 1];
        chatHistory[MAX_HISTORY_MESSAGES - 1] = { role, content };
    }
}
void initConversationHistory() { historyCount = 0; appendMessage("system", systemPromptText); }
void resetConversationHistory() { initConversationHistory(); Serial.println("[HIST] Erased"); }

// ---------------- AUDIO DSP & RING BUFFER ----------------
static inline float applySoftLimiter(float s) {
    if (s > LIMIT_THRESH) { float ex = s - LIMIT_THRESH; return LIMIT_THRESH + ((LIMIT_MAX - LIMIT_THRESH) * ex) / (LIMIT_MAX - LIMIT_THRESH + ex); }
    if (s < -LIMIT_THRESH) { float ex = -s - LIMIT_THRESH; return -LIMIT_THRESH - ((LIMIT_MAX - LIMIT_THRESH) * ex) / (LIMIT_MAX - LIMIT_THRESH + ex); }
    return s;
}
static inline int16_t clipToInt16(float s) { return (s > 32767.0f) ? 32767 : (s < -32768.0f) ? -32768 : (int16_t)s; }

class AudioRingBuffer {
    uint8_t* buf = nullptr;
    size_t cap = 0, head = 0, tail = 0, count = 0;
public:
    ~AudioRingBuffer() { if (buf) free(buf); }
    bool init(size_t c) {
        if (buf) free(buf);
        cap = c; head = tail = count = 0;
        buf = (uint8_t*)ps_malloc(cap);
        if (!buf) buf = (uint8_t*)malloc(cap);
        return buf != nullptr;
    }
    void reset() { head = tail = count = 0; }
    bool isValid() const { return buf != nullptr; }
    size_t availableRead() const { return count; }
    size_t availableWrite() const { return (cap > count) ? (cap - count) : 0; }
    size_t write(const uint8_t* data, size_t len) {
        if (!buf || len == 0) return 0;
        size_t toWrite = min(len, availableWrite());
        for (size_t i = 0; i < toWrite; i++) { buf[head] = data[i]; head = (head + 1) % cap; }
        count += toWrite; return toWrite;
    }
    size_t read(uint8_t* dest, size_t len) {
        if (!buf || len == 0 || count == 0) return 0;
        size_t toRead = min(len, count);
        for (size_t i = 0; i < toRead; i++) { dest[i] = buf[tail]; tail = (tail + 1) % cap; }
        count -= toRead; return toRead;
    }
};
AudioRingBuffer ttsRingBuffer;

struct ChunkedStreamReader {
    WiFiClientSecure* client;
    bool isChunked;
    size_t chunkRemaining;
    bool streamFinished;
    ChunkedStreamReader(WiFiClientSecure* c, bool chunked) : client(c), isChunked(chunked), chunkRemaining(0), streamFinished(false) {}
    size_t read(uint8_t* dest, size_t maxLen) {
        if (streamFinished || !dest || maxLen == 0) return 0;
        if (!isChunked) {
            if (!client->connected() && client->available() == 0) { streamFinished = true; return 0; }
            int n = client->readBytes((char*)dest, maxLen);
            if (n <= 0 && !client->connected()) streamFinished = true;
            return (n > 0) ? (size_t)n : 0;
        }
        size_t total = 0;
        while (total < maxLen && (client->connected() || client->available())) {
            if (chunkRemaining == 0) {
                String sizeLine = ""; unsigned long t0 = millis();
                while (sizeLine.length() == 0 && (client->connected() || client->available())) {
                    sizeLine = client->readStringUntil('\n'); sizeLine.trim();
                    if (millis() - t0 > 3000) break;
                }
                if (sizeLine.length() == 0) { if (!client->connected()) streamFinished = true; break; }
                int semi = sizeLine.indexOf(';'); if (semi >= 0) sizeLine = sizeLine.substring(0, semi);
                long cSize = strtol(sizeLine.c_str(), NULL, 16);
                if (cSize <= 0) { streamFinished = true; break; }
                chunkRemaining = (size_t)cSize;
            }
            size_t toRead = min(maxLen - total, chunkRemaining);
            int n = client->readBytes((char*)(dest + total), toRead);
            if (n > 0) { total += n; chunkRemaining -= n; if (chunkRemaining == 0) client->readStringUntil('\n'); }
            else { if (!client->connected() && client->available() == 0) streamFinished = true; break; }
        }
        return total;
    }
};

// ---------------- I2S INIT (FIXED FOR ESP-IDF / PLATFORMIO) ----------------
void initHardware() {
    // 1. INMP441 Microphone on I2S_NUM_1 (16kHz Mono 16-bit)
    i2s_chan_config_t rx_cfg = I2S_CHANNEL_DEFAULT_CONFIG(I2S_MIC_PORT, I2S_ROLE_MASTER);
    rx_cfg.dma_desc_num = 8;
    rx_cfg.dma_frame_num = 256;
    ESP_ERROR_CHECK(i2s_new_channel(&rx_cfg, NULL, &rx_handle));

    i2s_std_config_t mic_std = {
        .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(MIC_SAMPLE_RATE),
        .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_MONO),
        .gpio_cfg = {
            .mclk = I2S_GPIO_UNUSED,
            .bclk = (gpio_num_t)I2S_MIC_SCK,
            .ws = (gpio_num_t)I2S_MIC_WS,
            .dout = I2S_GPIO_UNUSED,
            .din = (gpio_num_t)I2S_MIC_SD,
            .invert_flags = {}
        },
    };
    mic_std.slot_cfg.slot_mask = I2S_STD_SLOT_LEFT;
    ESP_ERROR_CHECK(i2s_channel_init_std_mode(rx_handle, &mic_std));
    ESP_ERROR_CHECK(i2s_channel_enable(rx_handle));

    // 2. MAX98357A Speaker on I2S_NUM_0 (24kHz Stereo 32-bit)
    i2s_chan_config_t tx_cfg = I2S_CHANNEL_DEFAULT_CONFIG(I2S_SPK_PORT, I2S_ROLE_MASTER);
    tx_cfg.dma_desc_num = 8;
    tx_cfg.dma_frame_num = 512;
    tx_cfg.auto_clear = true;
    ESP_ERROR_CHECK(i2s_new_channel(&tx_cfg, &tx_handle, NULL));

    i2s_std_config_t spk_std = {
        .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(SPK_SAMPLE_RATE),
        .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_STEREO),
        .gpio_cfg = {
            .mclk = I2S_GPIO_UNUSED,
            .bclk = (gpio_num_t)I2S_SPK_BCLK,
            .ws = (gpio_num_t)I2S_SPK_LRC,
            .dout = (gpio_num_t)I2S_SPK_DIN,
            .din = I2S_GPIO_UNUSED,
            .invert_flags = {}
        },
    };
    ESP_ERROR_CHECK(i2s_channel_init_std_mode(tx_handle, &spk_std));
    ESP_ERROR_CHECK(i2s_channel_enable(tx_handle));
    Serial.println("[I2S] Hardware ready (Mic: I2S1 | Spk: I2S0)");
}

// ---------------- WAKE ACK AUDIO ----------------
void playWakeAckTone() {
    const float freqs[] = { 880.0f, 1174.66f };
    const int totalSamples = (SPK_SAMPLE_RATE * 80) / 1000;
    const size_t CHUNK = 128;
    static int32_t stereo[CHUNK * 2];
    for (int t = 0; t < 2; t++) {
        for (int i = 0; i < totalSamples; i += CHUNK) {
            int count = min((int)CHUNK, totalSamples - i);
            for (int j = 0; j < count; j++) {
                float raw = sinf(2.0f * 3.14159265f * freqs[t] * ((float)(i + j) / SPK_SAMPLE_RATE)) * 16000.0f * (1.0f - (float)(i + j) / totalSamples);
                int32_t s32 = ((int32_t)clipToInt16(applySoftLimiter(raw))) << 16;
                stereo[j * 2] = s32; stereo[j * 2 + 1] = s32;
            }
            size_t written = 0;
            i2s_channel_write(tx_handle, stereo, count * sizeof(int32_t) * 2, &written, portMAX_DELAY);
        }
    }
    memset(stereo, 0, sizeof(stereo));
    size_t zeroW = 0; i2s_channel_write(tx_handle, stereo, sizeof(stereo), &zeroW, portMAX_DELAY);
}

uint8_t* wakeAckPcmBuffer = nullptr;
size_t wakeAckPcmSize = 0;

void cacheWakeAckAudio(const char* phrase) {
    if (WiFi.status() != WL_CONNECTED) return;
    WiFiClientSecure client; client.setInsecure(); client.setTimeout(8000);
    if (!client.connect("api.wit.ai", 443)) return;
    client.setNoDelay(true);

    JsonDocument doc;
    doc["q"] = phrase; doc["voice"] = witVoice; doc["style"] = witStyle; doc["speed"] = witSpeed; doc["pitch"] = witPitch;
    String payload; serializeJson(doc, payload);
    client.print(String("POST /synthesize HTTP/1.1\r\nHost: api.wit.ai\r\nAuthorization: Bearer ") + witToken +
                 "\r\nContent-Type: application/json\r\nAccept: audio/raw\r\nContent-Length: " +
                 String(payload.length()) + "\r\nConnection: close\r\n\r\n" + payload);

    unsigned long to = millis() + 8000;
    while (client.connected() && !client.available() && millis() < to) delay(2);
    if (client.readStringUntil('\n').indexOf("200") < 0) { client.stop(); return; }

    bool chunked = false;
    while (client.connected()) {
        String line = client.readStringUntil('\n'); line.trim();
        if (line.length() == 0) break;
        line.toLowerCase();
        if (line.startsWith("transfer-encoding:") && line.indexOf("chunked") >= 0) chunked = true;
    }

    ChunkedStreamReader reader(&client, chunked);
    const size_t MAX_ACK_SZ = 96 * 1024;
    if (!wakeAckPcmBuffer) wakeAckPcmBuffer = psramFound() ? (uint8_t*)ps_malloc(MAX_ACK_SZ) : (uint8_t*)malloc(MAX_ACK_SZ);
    if (!wakeAckPcmBuffer) { client.stop(); return; }

    wakeAckPcmSize = 0;
    uint8_t hdr[256]; size_t hdrRead = 0; unsigned long hdrTo = millis() + 3000;
    while (hdrRead < 128 && !reader.streamFinished && millis() < hdrTo) {
        size_t n = reader.read(hdr + hdrRead, 128 - hdrRead);
        if (n > 0) hdrRead += n; else delay(1);
    }
    size_t dataOff = 0;
    if (hdrRead >= 12 && memcmp(hdr, "RIFF", 4) == 0) {
        for (size_t i = 12; i + 8 <= hdrRead; i++) {
            if (memcmp(hdr + i, "data", 4) == 0) { dataOff = i + 8; break; }
        }
        if (dataOff == 0 || dataOff >= hdrRead) dataOff = 44;
    }
    if (dataOff % 2 != 0) dataOff++;
    if (hdrRead > dataOff) {
        size_t keep = (hdrRead - dataOff) & ~1;
        memcpy(wakeAckPcmBuffer, hdr + dataOff, keep);
        wakeAckPcmSize += keep;
    }
    static uint8_t tmp[1024];
    while (!reader.streamFinished && (wakeAckPcmSize + sizeof(tmp) <= MAX_ACK_SZ)) {
        size_t n = reader.read(tmp, sizeof(tmp));
        if (n > 0) { memcpy(wakeAckPcmBuffer + wakeAckPcmSize, tmp, n); wakeAckPcmSize += n; }
        else delay(1);
    }
    wakeAckPcmSize &= ~1;
    client.stop();
}

void playWakeAck() {
    if (!wakeAckPcmBuffer || wakeAckPcmSize < sizeof(int16_t)) { playWakeAckTone(); return; }
    const size_t CHUNK = 256;
    static int32_t stereo[CHUNK * 2];
    int16_t* pcm = (int16_t*)wakeAckPcmBuffer;
    size_t totalSamples = wakeAckPcmSize / sizeof(int16_t);
    float compEnv = 0.0f, dc_in = 0.0f, dc_out = 0.0f;
    float dt = 1.0f / (float)SPK_SAMPLE_RATE;
    float aA = 1.0f - expf(-dt / (COMP_ATTACK_MS * 0.001f));
    float rA = 1.0f - expf(-dt / (COMP_RELEASE_MS * 0.001f));

    for (size_t i = 0; i < totalSamples; i += CHUNK) {
        size_t count = min(CHUNK, totalSamples - i);
        for (size_t j = 0; j < count; j++) {
            float s = (float)pcm[i + j];
            if ((i + j) < 240) s *= (float)(i + j) / 240.0f;
            if ((totalSamples - (i + j)) < 240) s *= (float)(totalSamples - (i + j)) / 240.0f;
            float amp = fabsf(s);
            compEnv = (amp > compEnv) ? (aA * amp + (1.0f - aA) * compEnv) : (rA * amp + (1.0f - rA) * compEnv);
            float cg = (compEnv > COMP_THRESHOLD) ? ((1.0f / COMP_RATIO) + (1.0f - (1.0f / COMP_RATIO)) * (COMP_THRESHOLD / compEnv)) : 1.0f;
            s = s * cg * STREAM_GAIN;
            float out = s - dc_in + DC_BLOCKER_R * dc_out;
            dc_in = s; dc_out = out;
            int32_t s32 = ((int32_t)clipToInt16(applySoftLimiter(out))) << 16;
            stereo[j * 2] = s32; stereo[j * 2 + 1] = s32;
        }
        size_t w = 0; i2s_channel_write(tx_handle, stereo, count * sizeof(int32_t) * 2, &w, portMAX_DELAY);
    }
    memset(stereo, 0, sizeof(stereo));
    size_t zw = 0; i2s_channel_write(tx_handle, stereo, sizeof(stereo), &zw, portMAX_DELAY);
}

// ---------------- RECORDING, STT & LLM ----------------
void trimSilence() {
    if (recordedAudioSize == 0 || !recordingBuffer) return;
    int16_t* samples = (int16_t*)recordingBuffer;
    int total = recordedAudioSize / sizeof(int16_t);
    int first = 0; while (first < total && abs(samples[first]) < 400) first++;
    int start = max(0, first - (MIC_SAMPLE_RATE * 100) / 1000);
    int last = total - 1; while (last > start && abs(samples[last]) < 400) last--;
    int end = min(total, last + (MIC_SAMPLE_RATE * 140) / 1000);
    int trimmed = end - start;
    if (trimmed > (MIC_SAMPLE_RATE / 2) && (start > 0 || end < total)) {
        if (start > 0) memmove(recordingBuffer, recordingBuffer + start * sizeof(int16_t), trimmed * sizeof(int16_t));
        recordedAudioSize = trimmed * sizeof(int16_t);
    }
}

void recordAudio() {
    recordedAudioSize = 0;
    size_t bytesRead = 0;
    static uint8_t temp[512];
    bool speechStarted = false;
    unsigned long startT = millis(), lastSoundT = millis();
    while (millis() - startT <= 8000 && recordedAudioSize + sizeof(temp) <= RECORD_BUF_SIZE) {
        if (i2s_channel_read(rx_handle, temp, sizeof(temp), &bytesRead, pdMS_TO_TICKS(50)) == ESP_OK && bytesRead > 0) {
            int16_t* s = (int16_t*)temp; int count = bytesRead / sizeof(int16_t); int16_t maxS = 0;
            for (int i = 0; i < count; i++) {
                int32_t v = (int32_t)s[i] * MIC_GAIN_MULT;
                int16_t val = (v > 32767) ? 32767 : (v < -32768) ? -32768 : (int16_t)v;
                s[i] = val; if (abs(val) > maxS) maxS = abs(val);
            }
            if (maxS > 500) { speechStarted = true; lastSoundT = millis(); }
            memcpy(recordingBuffer + recordedAudioSize, temp, bytesRead);
            recordedAudioSize += bytesRead;
            if (speechStarted && (millis() - lastSoundT > 1200)) break;
        }
    }
    trimSilence();
}

void buildWavHeader(uint8_t* h, int pcmSize, int rate) {
    int total = pcmSize + 36, br = rate * 2;
    memcpy(h, "RIFF", 4); memcpy(h + 8, "WAVEfmt ", 8);
    h[4]=total&0xff; h[5]=(total>>8)&0xff; h[6]=(total>>16)&0xff; h[7]=(total>>24)&0xff;
    h[16]=16; h[17]=0; h[18]=0; h[19]=0; h[20]=1; h[21]=0; h[22]=1; h[23]=0;
    h[24]=rate&0xff; h[25]=(rate>>8)&0xff; h[26]=(rate>>16)&0xff; h[27]=(rate>>24)&0xff;
    h[28]=br&0xff; h[29]=(br>>8)&0xff; h[30]=(br>>16)&0xff; h[31]=(br>>24)&0xff;
    h[32]=2; h[33]=0; h[34]=16; h[35]=0; memcpy(h + 36, "data", 4);
    h[40]=pcmSize&0xff; h[41]=(pcmSize>>8)&0xff; h[42]=(pcmSize>>16)&0xff; h[43]=(pcmSize>>24)&0xff;
}

String sendAudioToGroqSTT() {
    if (recordedAudioSize == 0 || WiFi.status() != WL_CONNECTED) return "";
    WiFiClientSecure client; client.setInsecure(); client.setTimeout(15000);
    if (!client.connect("api.groq.com", 443)) return "";
    client.setNoDelay(true);

    String b = "----WebKitFormBoundary7MA4YWxkTrZu0gW";
    uint8_t wav[44]; buildWavHeader(wav, recordedAudioSize, MIC_SAMPLE_RATE);
    String head = "--" + b + "\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n" + String(groqWhisperModel) +
                  "\r\n--" + b + "\r\nContent-Disposition: form-data; name=\"language\"\r\n\r\nen\r\n--" + b +
                  "\r\nContent-Disposition: form-data; name=\"temperature\"\r\n\r\n0.0\r\n--" + b +
                  "\r\nContent-Disposition: form-data; name=\"response_format\"\r\n\r\njson\r\n--" + b +
                  "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"speech.wav\"\r\nContent-Type: audio/wav\r\n\r\n";
    String tail = "\r\n--" + b + "--\r\n";
    size_t totalLen = head.length() + sizeof(wav) + recordedAudioSize + tail.length();

    client.print(String("POST /openai/v1/audio/transcriptions HTTP/1.1\r\nHost: api.groq.com\r\nAuthorization: Bearer ") +
                 groqApiKey + "\r\nContent-Type: multipart/form-data; boundary=" + b +
                 "\r\nContent-Length: " + String(totalLen) + "\r\nConnection: close\r\n\r\n" + head);
    client.write(wav, sizeof(wav));
    for (size_t sent = 0; sent < recordedAudioSize; ) {
        size_t n = min((size_t)8192, recordedAudioSize - sent);
        client.write(recordingBuffer + sent, n); sent += n;
    }
    client.print(tail);

    unsigned long to = millis() + 15000;
    while (client.connected() && !client.available()) { if (millis() > to) { client.stop(); return ""; } delay(5); }
    bool isOk = (client.readStringUntil('\n').indexOf("200") >= 0);
    while (client.connected()) { String l = client.readStringUntil('\n'); l.trim(); if (l.length() == 0) break; }
    String resp = "";
    while (client.connected() || client.available()) { while (client.available()) resp += (char)client.read(); delay(1); }
    client.stop();
    if (!isOk) return "";

    JsonDocument doc;
    if (deserializeJson(doc, resp)) return "";
    String tr = doc["text"] | ""; tr.trim();
    return tr;
}

String getGroqLLMResponse(const String& prompt) {
    if (prompt.length() == 0 || WiFi.status() != WL_CONNECTED) return "";
    appendMessage("user", prompt);

    WiFiClientSecure client; client.setInsecure(); client.setTimeout(15000);
    HTTPClient https;
    if (!https.begin(client, "https://api.groq.com/openai/v1/chat/completions")) { if (historyCount > 1) historyCount--; return ""; }
    https.setTimeout(15000);
    https.addHeader("Content-Type", "application/json");
    https.addHeader("Authorization", String("Bearer ") + groqApiKey);

    JsonDocument doc;
    doc["model"] = groqLlmModel; doc["temperature"] = 0.6; doc["max_tokens"] = 80; doc["reasoning_format"] = "hidden";
    JsonArray msgs = doc["messages"].to<JsonArray>();
    for (int i = 0; i < historyCount; i++) {
        JsonObject m = msgs.add<JsonObject>(); m["role"] = chatHistory[i].role; m["content"] = chatHistory[i].content;
    }
    String body; serializeJson(doc, body);
    int code = https.POST(body);
    String answer = "";
    if (code == HTTP_CODE_OK) {
        JsonDocument rDoc;
        if (!deserializeJson(rDoc, https.getString())) {
            answer = rDoc["choices"][0]["message"]["content"] | ""; answer.trim();
            if (answer.length() > 0) appendMessage("assistant", answer);
        }
    }
    if (answer.length() == 0 && historyCount > 1) historyCount--;
    https.end();
    return answer;
}

bool streamWitAiTTSAudio(const String& cleaned);   // defined below

// Long answers are split at sentence or word boundaries into pieces of about 180 characters,
// and each piece is spoken in turn. One long Wit request is what made long answers silent.
static void speakInChunks(const String& text) {
    const size_t MAX_CHUNK = 180;
    String rest = text;
    rest.trim();
    while (rest.length() > 0) {
        String chunk;
        if (rest.length() <= MAX_CHUNK) {
            chunk = rest;
            rest = "";
        } else {
            int cut = -1;
            for (int i = (int)MAX_CHUNK; i > 40; i--) {
                char c = rest[i];
                if (c == '.' || c == '!' || c == '?' || c == ',' || c == ' ') { cut = i + 1; break; }
            }
            if (cut < 0) cut = (int)MAX_CHUNK;
            chunk = rest.substring(0, cut);
            rest = rest.substring(cut);
            rest.trim();
        }
        chunk.trim();
        if (chunk.length() == 0) continue;
        if (!streamWitAiTTSAudio(chunk)) streamWitAiTTSAudio(chunk);   // retry once
    }
}

String cleanTextForTTS(const String& input) {
    String clean = ""; clean.reserve(input.length());
    bool inB = false;
    for (size_t i = 0; i < input.length(); i++) {
        char c = input[i];
        if (c == '<' || c == '[' || c == '{') { inB = true; continue; }
        if (c == '>' || c == ']' || c == '}') { inB = false; continue; }
        if (inB || c == '*' || c == '#' || c == '`' || c == '~' || c == '_' || c == '\\' || c == '/' || c == '^') continue;
        if (c >= 32 && c <= 126) clean += c;
        else if ((c == '\n' || c == ' ') && clean.length() > 0 && clean[clean.length() - 1] != ' ') clean += ' ';
    }
    clean.trim(); return clean;
}

// ---------------- FACE LIP-SYNC & STREAMING TTS ----------------
void drawFace(float mouthLevel) {
    mouthLevel = constrain(mouthLevel, 0.0f, 1.0f);
    display.clearDisplay();
    display.fillRoundRect(24, 6, 30, 26, 8, SH110X_WHITE);
    display.fillRoundRect(74, 6, 30, 26, 8, SH110X_WHITE);
    const int cx = SCREEN_WIDTH / 2;
    if (mouthLevel < 0.08f) {
        display.fillRoundRect(cx - 12, 46, 24, 3, 1, SH110X_WHITE);
        display.fillRoundRect(cx - 16, 43, 5, 3, 1, SH110X_WHITE);
        display.fillRoundRect(cx + 11, 43, 5, 3, 1, SH110X_WHITE);
    } else {
        int h = 4 + (int)(mouthLevel * 14.0f), w = 22 + (int)(mouthLevel * 6.0f);
        display.fillRoundRect(cx - w / 2, 42, w, h, min(6, h / 2), SH110X_WHITE);
    }
    display.display();
}

void updateScrollingOLED(const String& fullText, size_t charIndex) {
    (void)fullText; (void)charIndex;
    drawFace(g_ttsActive ? g_mouthLevel : 0.0f);
}

// Raises this task's priority while it is playing speech, so the WebSocket / camera-stream
// tasks can't interrupt the audio and make it stutter. Restores the old priority on exit.
struct PrioBoost {
    UBaseType_t old;
    PrioBoost(UBaseType_t p) { old = uxTaskPriorityGet(NULL); vTaskPrioritySet(NULL, p); }
    ~PrioBoost() { vTaskPrioritySet(NULL, old); }
};

bool streamWitAiTTSAudio(const String& cleaned) {
    PrioBoost boost(5);
    if (cleaned.length() == 0 || WiFi.status() != WL_CONNECTED) return false;
    g_ttsText = cleaned; g_audioSamplesPlayed = 0; g_ttsActive = true;
    broadcastStatus("speaking");

    WiFiClientSecure client; client.setInsecure(); client.setTimeout(8000);
    if (!client.connect("api.wit.ai", 443)) { g_ttsActive = false; return false; }
    client.setNoDelay(true);

    JsonDocument doc;
    doc["q"] = cleaned; doc["voice"] = witVoice; doc["style"] = witStyle; doc["speed"] = witSpeed; doc["pitch"] = witPitch;
    String payload; serializeJson(doc, payload);
    client.print(String("POST /synthesize HTTP/1.1\r\nHost: api.wit.ai\r\nAuthorization: Bearer ") + witToken +
                 "\r\nContent-Type: application/json\r\nAccept: audio/raw\r\nContent-Length: " +
                 String(payload.length()) + "\r\nConnection: close\r\n\r\n" + payload);

    unsigned long to = millis() + 10000;
    while (client.connected() && !client.available() && millis() < to) delay(2);
    if (client.readStringUntil('\n').indexOf("200") < 0) { client.stop(); g_ttsActive = false; return false; }

    bool chunked = false;
    while (client.connected()) {
        String l = client.readStringUntil('\n'); l.trim();
        if (l.length() == 0) break;
        l.toLowerCase();
        if (l.startsWith("transfer-encoding:") && l.indexOf("chunked") >= 0) chunked = true;
    }

    ChunkedStreamReader reader(&client, chunked);
    ttsRingBuffer.reset();
    uint8_t hdr[256]; size_t hdrRead = 0; unsigned long hdrTo = millis() + 3000;
    while (hdrRead < 128 && !reader.streamFinished && millis() < hdrTo) {
        size_t n = reader.read(hdr + hdrRead, 128 - hdrRead);
        if (n > 0) hdrRead += n; else delay(1);
    }
    if (hdrRead == 0) { client.stop(); g_ttsActive = false; return false; }

    size_t dataOff = 0;
    if (hdrRead >= 12 && memcmp(hdr, "RIFF", 4) == 0) {
        for (size_t i = 12; i + 8 <= hdrRead; i++) if (memcmp(hdr + i, "data", 4) == 0) { dataOff = i + 8; break; }
        if (dataOff == 0 || dataOff >= hdrRead) dataOff = 44;
    }
    if (dataOff % 2 != 0) dataOff++;
    if (hdrRead > dataOff) ttsRingBuffer.write(hdr + dataOff, (hdrRead - dataOff) & ~1);

    static uint8_t net[2048];
    unsigned long preStart = millis();
    while (ttsRingBuffer.availableRead() < STREAM_PREBUF_BYTES && !reader.streamFinished && millis() - preStart < 2500) {
        size_t n = reader.read(net, min(sizeof(net), ttsRingBuffer.availableWrite()));
        if (n > 0) ttsRingBuffer.write(net, n); else delay(2);
    }

    const size_t CHUNK_SZ = 256;
    static int16_t mono[CHUNK_SZ];
    static int32_t stereo[CHUNK_SZ * 2];
    float compEnv = 0.0f, dc_in = 0.0f, dc_out = 0.0f;
    float dt = 1.0f / (float)SPK_SAMPLE_RATE;
    float aA = 1.0f - expf(-dt / (COMP_ATTACK_MS * 0.001f));
    float rA = 1.0f - expf(-dt / (COMP_RELEASE_MS * 0.001f));
    size_t played = 0; unsigned long lastRecv = millis(), lastDisp = millis();
    drawFace(0.0f);

    while (!reader.streamFinished || ttsRingBuffer.availableRead() >= sizeof(int16_t)) {
        while (!reader.streamFinished && ttsRingBuffer.availableWrite() >= 1024 && (client.available() > 0 || ttsRingBuffer.availableRead() < STREAM_PREBUF_BYTES)) {
            size_t n = reader.read(net, min(sizeof(net), ttsRingBuffer.availableWrite()));
            if (n > 0) { ttsRingBuffer.write(net, n); lastRecv = millis(); } else break;
        }
        if (ttsRingBuffer.availableRead() >= sizeof(mono)) {
            size_t bytes = ttsRingBuffer.read((uint8_t*)mono, sizeof(mono));
            size_t count = bytes / sizeof(int16_t);
            float sum = 0.0f; for (size_t i = 0; i < count; i++) sum += fabsf((float)mono[i]);
            g_mouthLevel = 0.6f * g_mouthLevel + 0.4f * min(1.0f, (sum / count) / 5000.0f);
            for (size_t i = 0; i < count; i++) {
                float s = (float)mono[i]; if (played < 240) s *= (float)played / 240.0f;
                float amp = fabsf(s);
                compEnv = (amp > compEnv) ? (aA * amp + (1.0f - aA) * compEnv) : (rA * amp + (1.0f - rA) * compEnv);
                float cg = (compEnv > COMP_THRESHOLD) ? ((1.0f / COMP_RATIO) + (1.0f - (1.0f / COMP_RATIO)) * (COMP_THRESHOLD / compEnv)) : 1.0f;
                s = s * cg * STREAM_GAIN;
                float out = s - dc_in + DC_BLOCKER_R * dc_out; dc_in = s; dc_out = out;
                int32_t s32 = ((int32_t)clipToInt16(applySoftLimiter(out))) << 16;
                stereo[i * 2] = s32; stereo[i * 2 + 1] = s32; played++;
            }
            size_t w = 0; i2s_channel_write(tx_handle, stereo, count * sizeof(int32_t) * 2, &w, portMAX_DELAY);
            if (millis() - lastDisp >= 70) { lastDisp = millis(); drawFace(g_mouthLevel); }
        } else if (reader.streamFinished) {
            break;
        } else {
            if (millis() - lastRecv > 5000) break;
            delay(1);
        }
    }
    memset(stereo, 0, sizeof(stereo));
    size_t zw = 0; i2s_channel_write(tx_handle, stereo, sizeof(stereo), &zw, portMAX_DELAY);
    client.stop();
    g_ttsActive = false; g_mouthLevel = 0.0f; drawFace(0.0f);
    return true;
}

// ---------------- PIPELINE & WEBSOCKET ----------------
bool isVisualQuestion(String q) {
    q.toLowerCase(); q.trim();
    const char* trig[] = {"what do you see","what can you see","can you see","describe what you see","what is this","what's this","what is that","what is in front","describe this","read this","identify this","what am i holding","recognize this"};
    for (auto p : trig) if (q.indexOf(p) >= 0) return true;
    const char* ctx[] = {"see","look","camera","image","picture","photo","color","colour"};
    const char* dei[] = {"this","that","here","there","my","front","show","holding"};
    for (auto c : ctx) if (q.indexOf(c) >= 0) for (auto d : dei) if (q.indexOf(d) >= 0) return true;
    return false;
}

void executeVoicePipeline() {
    pipelineActive = true;
    broadcastStatus("thinking");
    if (recordedAudioSize >= 1600) {
        unsigned long tStt = millis();
        String q = sendAudioToGroqSTT();
        Serial.printf("[TIME] STT %lu ms, WiFi RSSI %d dBm\n", millis() - tStt, WiFi.RSSI());
        if (q.length() > 0) {
            Serial.printf("\n[YOU] %s\n", q.c_str());
            drawFace(0.0f);
            bool visual = isVisualQuestion(q);
            broadcastTranscript("user", visual ? "vision" : "voice", q);

            String a;
            bool startFollowAfter = false;
            if (isStopFollowCommand(q)) { camStopFollow(); a = "Okay, I've stopped."; }
            else if (isFollowCommand(q)) { startFollowAfter = true; a = "Okay. Stand in front of me and stay still. I'll lock on in a moment."; }
            else if (tryAnswerDateTimeQuery(q, a)) {
                String ds = phoneAwareDateShort(), ts = phoneAwareTime();
                if (ts.length() > 0 && !appTimerActive) displayDateTimeOnOled(ds, ts);
            }
            else if (visual) { a = getGroqVisionResponse(q); if (!a.length()) a = "I couldn't capture an image. Check the camera wiring."; }
            else {
                unsigned long tLlm = millis();
                a = getGroqLLMResponse(q);
                Serial.printf("[TIME] LLM %lu ms\n", millis() - tLlm);
            }

            if (a.length() > 0) {
                Serial.printf("[AURA] %s\n", a.c_str());
                String cleaned = cleanTextForTTS(a);
                broadcastTranscript("aura", visual ? "vision" : "voice", cleaned);
                unsigned long tTts = millis();
                speakInChunks(cleaned);
                Serial.printf("[TIME] TTS %lu ms\n", millis() - tTts);
                if (startFollowAfter) { appStreamCam = false; camStartFollow(); }
            }
        }
    }
    size_t fl = 0; static uint8_t dummy[512];
    for (int i = 0; i < 4; i++) i2s_channel_read(rx_handle, dummy, sizeof(dummy), &fl, 10);
    wakeTriggered = false; pipelineActive = false;
    broadcastStatus("idle");
}

void onWebSocketEvent(uint8_t num, WStype_t type, uint8_t* payload, size_t length) {
    if (type == WStype_CONNECTED) {
        broadcastStatus(pipelineActive ? "thinking" : "idle");
        webSocket.sendTXT(num, "{\"type\":\"need_time\"}");   // app can reply with datetime / time_sync
    } else if (type == WStype_TEXT) {
        JsonDocument doc;
        if (deserializeJson(doc, payload, length)) return;
        const char* cmd = doc["type"] | "";

        if (strcmp(cmd, "move") == 0) {
            // App sends F/B/L/R/S; camera manual control expects f/b/l/r/s
            const char* d = doc["dir"] | "S";
            if (d[0] == 'F') camSend('f');
            else if (d[0] == 'B') camSend('b');
            else if (d[0] == 'L') camSend('l');
            else if (d[0] == 'R') camSend('r');
            else camSend('s');
        } else if (strcmp(cmd, "follow") == 0) {
            bool en = doc["enabled"] | false;
            if (en) { appStreamCam = false; camStartFollow(); } else camStopFollow();
            broadcastStatus("idle");
        } else if (strcmp(cmd, "datetime") == 0) {
            int64_t epoch = doc["epoch"] | 0LL;
            if (epoch > 100000000000LL) epoch /= 1000;   // JavaScript Date.now() is in milliseconds
            if (epoch > 1700000000LL) syncClockFromEpoch(epoch);
            String dStr = String(doc["date"] | "");
            String tStr = String(doc["time"] | "");
            dStr.trim(); tStr.trim();
            if (tStr.length() > 0) parseClockString(tStr);          // phone's exact HH:MM
            if (dStr.length() > 0) g_phoneDate = dStr.substring(0, 20);   // phone's exact date
            if (dStr.length() == 0) dStr = formatCurrentDateSpoken();
            if (tStr.length() == 0) tStr = formatCurrentTimeSpoken();
            // (no OLED popup here any more: the clock is stored silently; use the touch
            //  sensor's Time screen, or ask Aura for the time/date)
        } else if (strcmp(cmd, "set_voice") == 0) {
            String v = doc["voice"] | "";
            if (isValidWitVoice(v)) {
                witVoice = v;
                saveVoiceToFlash(v);
                Serial.printf("[VOICE] %s\n", v.c_str());
                broadcastStatus(pipelineActive ? "busy" : "idle");
            }
        } else if (strcmp(cmd, "show_time") == 0) {
            g_displayMode = MODE_TIME;
            appTimerActive = false;
            customOledUntilMs = 0;
            g_lastScreenDrawMs = 0;
        } else if (strcmp(cmd, "oled_mood") == 0) {
            String m = doc["mood"] | "default";
            g_displayMode = MODE_EYES;
            appTimerActive = false;
            customOledUntilMs = 0; lastActivityMs = millis();
            if (m == "sleep") eyesSleep();
            else {
                eyesAwake();
                if (m == "happy") roboEyes.setMood(HAPPY);
                else if (m == "tired") roboEyes.setMood(TIRED);
                else if (m == "angry") roboEyes.setMood(ANGRY);
                else roboEyes.setMood(DEFAULT);
            }
        } else if (strcmp(cmd, "time_sync") == 0) {
            // App sends {type:"time_sync", time:"HH:MM"} or time:"HH:MM:SS"
            g_phoneTime = String(doc["time"] | "");
            g_phoneTime.trim();
            parseClockString(g_phoneTime);
            g_phoneDate = String(doc["date"] | "");   // e.g. "Thu 18 Dec 2026"
            g_phoneDate.trim();
            if (g_phoneDate.length() > 20) g_phoneDate = g_phoneDate.substring(0, 20);
            g_lastScreenDrawMs = 0;   // loop() redraws the time screen (if shown)
            Serial.printf("[TIME_SYNC] phone time = %s\n", g_phoneTime.c_str());
        } else if (strcmp(cmd, "oled_text") == 0) {
            String txt = doc["text"] | "";
            if (txt.length() > 0) {
                appTimerActive = false;
                { DisplayLock dl(200); displayCustomOledText(txt); }
            }
        } else if (strcmp(cmd, "timer") == 0) {
            { DisplayLock dl(200); handleTimerMessage(doc); }
        } else if (strcmp(cmd, "cam_stream") == 0) {
            appStreamCam = doc["enabled"] | false;
            if (appStreamCam && g_following) camStopFollow();
        } else if (strcmp(cmd, "ask") == 0 && !pipelineActive) {
            appTextPrompt = doc["prompt"] | "";
        } else if (strcmp(cmd, "trigger_listen") == 0 && !pipelineActive) {
            appTriggerListen = true;
        } else if (strcmp(cmd, "clear_history") == 0) {
            resetConversationHistory();

        // ---- WiFi provisioning ----
        } else if (strcmp(cmd, "wifi_scan") == 0) {
            // Only scan while in setup mode: scanning while connected to the router freezes
            // all WiFi traffic for a few seconds (voice / camera stutter).
            bool refresh = doc["refresh"] | false;
            if (apMode && (refresh || g_scanJson.length() == 0)) doScan();
            if (g_scanJson.length() == 0) g_scanJson = "{\"type\":\"wifi_list\",\"networks\":[]}";
            webSocket.sendTXT(num, g_scanJson);
        } else if (strcmp(cmd, "wifi_connect") == 0) {
            pendingSsid = String(doc["ssid"] | "");
            pendingPass = String(doc["pass"] | "");
            if (pendingSsid.length() > 0) pendingConnect = true;   // handled in loop()
        } else if (strcmp(cmd, "wifi_forget") == 0) {
            clearCreds();
            delay(300);
            ESP.restart();                                         // reboots into setup mode
        }
    }
}

void webSocketTask(void* param) {
    (void)param;
    for (;;) { webSocket.loop(); vTaskDelay(pdMS_TO_TICKS(10)); }
}

// ---------------- WIFI PROVISIONING LOGIC ----------------
static void startMdns() {
    MDNS.end();
    if (MDNS.begin("aura-s3")) {
        MDNS.addService("aura", "tcp", 81);        // app control (WebSocket)
        MDNS.addService("aura-cam", "tcp", 82);    // live camera feed
        Serial.println("[MDNS] Found as aura-s3.local");
    }
}

// Starts the "Aura-Setup" hotspot so the app can send the home WiFi details
static void startSetupAP() {
    WiFi.mode(WIFI_STA);
    doScan();                                       // scan first, before the hotspot goes up
    WiFi.mode(WIFI_AP_STA);
    WiFi.softAP(SETUP_AP_SSID, SETUP_AP_PASS);
    apMode = true;
    wifiConnected = false;
    Serial.printf("[AP] %s up at %s\n", SETUP_AP_SSID, WiFi.softAPIP().toString().c_str());
    showOledLines("WiFi setup mode", String("Join: ") + SETUP_AP_SSID + "\nPass: " + SETUP_AP_PASS + "\nThen open the app");
    startMdns();
}

// Starts the WebSocket + camera servers once. They work in both AP and normal mode.
static void startNetworkServices() {
    if (servicesStarted) return;
    servicesStarted = true;
    webSocket.begin();
    webSocket.onEvent(onWebSocketEvent);
    xTaskCreatePinnedToCore(webSocketTask, "WebSocketTask", 8192, NULL, 3, NULL, 1);
    Serial.println("[WS] Server started on port 81");
    streamServer.begin();
    xTaskCreatePinnedToCore(streamTask, "StreamTask", 8192, NULL, 2, NULL, 1);
}

static void sendWifiEvent(const char* state, const String& ip = "") {
    JsonDocument doc;
    doc["type"] = "wifi";
    doc["state"] = state;            // connecting | connected | failed
    doc["ssid"] = pendingSsid;
    doc["ip"] = ip;
    String out; serializeJson(doc, out);
    webSocket.broadcastTXT(out);
}

// Runs from loop() (never inside the WebSocket callback because it blocks for a few seconds)
static void connectToNewNetwork() {
    sendWifiEvent("connecting");
    showOledLines("Connecting to", pendingSsid);
    WiFi.begin(pendingSsid.c_str(), pendingPass.c_str());
    unsigned long t0 = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - t0 < 15000) delay(250);

    if (WiFi.status() == WL_CONNECTED) {
        saveCreds(pendingSsid, pendingPass);
        savedSsid = pendingSsid; savedPass = pendingPass;
        String ip = WiFi.localIP().toString();
        sendWifiEvent("connected", ip);
        showOledLines("WiFi Connected!", "IP: " + ip);
        customOledUntilMs = millis() + 4000UL;
        delay(2000);                                // give the app time to receive the IP
        WiFi.softAPdisconnect(true);
        WiFi.mode(WIFI_STA);
        WiFi.setSleep(false);
        apMode = false;
        wifiConnected = true;
        startMdns();
        cacheWakeAckAudio("Yes boss?");
        Serial.printf("[WiFi] Connected: %s\n", ip.c_str());
    } else {
        Serial.println("[WiFi] New network failed, staying in setup mode");
        sendWifiEvent("failed");
        WiFi.disconnect();
        showOledLines("Connect failed", String("Check password\nJoin: ") + SETUP_AP_SSID + "\nand try again");
    }
}

// ---------------- ESP-SR MULTINET (CORE 0) ----------------
void initWakeWordEngine() {
    models = esp_srmodel_init("model");
    if (!models) return;
    char* mn_name = esp_srmodel_filter(models, ESP_MN_PREFIX, ESP_MN_ENGLISH);
    if (!mn_name) return;
    multinet = esp_mn_handle_from_name(mn_name);
    if (!multinet) return;
    model_data_mn = multinet->create(mn_name, 6000);
    if (!model_data_mn) return;
    mn_chunksize = multinet->get_samp_chunksize(model_data_mn);
    esp_mn_commands_alloc(multinet, model_data_mn);
    esp_mn_commands_add(1, "aura");
    esp_mn_commands_update();
    wakeNetReady = true;
    Serial.println("[MN] Active: 'Aura'");
}

void wakeWordTask(void* param) {
    (void)param;
    int16_t* audioChunk = (int16_t*)malloc(mn_chunksize * sizeof(int16_t));
    if (!audioChunk) { vTaskDelete(NULL); return; }
    size_t bytesRead = 0;
    while (true) {
        if (wakeNetReady && !pipelineActive && !wakeTriggered) {
            if (i2s_channel_read(rx_handle, audioChunk, mn_chunksize * sizeof(int16_t), &bytesRead, pdMS_TO_TICKS(50)) == ESP_OK && bytesRead > 0) {
                int count = bytesRead / sizeof(int16_t);
                for (int i = 0; i < count; i++) {
                    int32_t v = (int32_t)audioChunk[i] * MIC_GAIN_MULT;
                    audioChunk[i] = (v > 32767) ? 32767 : (v < -32768) ? -32768 : (int16_t)v;
                }
                if (multinet->detect(model_data_mn, audioChunk) == ESP_MN_STATE_DETECTED) {
                    esp_mn_results_t* res = multinet->get_results(model_data_mn);
                    for (int i = 0; res && i < res->num; i++) {
                        if (res->command_id[i] == 1) { Serial.println("[MN] AURA DETECTED!"); wakeTriggered = true; break; }
                    }
                }
            }
        } else {
            vTaskDelay(pdMS_TO_TICKS(50));
        }
    }
}

// ---------------- SETUP & LOOP ----------------
static void eyesTask(void* param);   // defined below loop body

void setup() {
    displayMutex = xSemaphoreCreateMutex();
    setCpuFrequencyMhz(240);
    Serial.begin(115200);
    delay(1000);

    pinMode(FORGET_BUTTON_PIN, INPUT_PULLUP);
    pinMode(TOUCH_PIN, INPUT_PULLDOWN);
    loadVoiceFromFlash();   // TTP223: HIGH while touched

    CamSerial.setRxBufferSize(32 * 1024);
    CamSerial.begin(CAM_UART_BAUD, SERIAL_8N1, CAM_SERIAL_RX, CAM_SERIAL_TX);
    CamSerial.setTimeout(CAM_DATA_TIMEOUT);
    camMutex = xSemaphoreCreateMutex();

    Wire.begin(OLED_SDA, OLED_SCL);
    Wire.setClock(400000);   // 400 kHz: much faster OLED refresh
    delay(10);
    if (display.begin(0x3C, true)) {
        display.clearDisplay(); display.setTextColor(SH110X_WHITE); display.setTextSize(1);
        display.setCursor(0, 0); display.println(F("Aura AI\nInit...")); display.display();
    }

    eyesSetup();
    max17048Read(true);   // first battery reading so the battery screen is ready

    recordingBuffer = psramFound() ? (uint8_t*)ps_malloc(RECORD_BUF_SIZE) : (uint8_t*)malloc(RECORD_BUF_SIZE);
    if (!recordingBuffer || !ttsRingBuffer.init(STREAM_RING_BUF_SZ)) while (1) delay(1000);

    initHardware();
    initConversationHistory();
    initWakeWordEngine();
    xTaskCreatePinnedToCore(wakeWordTask, "WakeWordTask", 12 * 1024, NULL, 5, NULL, 0);

    // Try the WiFi saved from the app. If there is none (or it fails), open the setup hotspot.
    loadCreds();
    bool ok = false;
    if (savedSsid.length() > 0) {
        Serial.printf("[WiFi] Trying saved network: %s\n", savedSsid.c_str());
        WiFi.mode(WIFI_STA);
        WiFi.begin(savedSsid.c_str(), savedPass.c_str());
        unsigned long start = millis();
        while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) { delay(500); Serial.print("."); }
        ok = (WiFi.status() == WL_CONNECTED);
    }

    if (ok) {
        WiFi.setSleep(false);
        wifiConnected = true;
        Serial.printf("\n[WiFi] Connected: %s\n", WiFi.localIP().toString().c_str());
        showOledLines("WiFi Connected!", "IP: " + WiFi.localIP().toString());
        delay(3000);
        cacheWakeAckAudio("Yes boss?");
        startMdns();
    } else {
        startSetupAP();
    }

    startNetworkServices();
    Serial.printf("[CAM] Live feed: http://%s:82/stream\n",
                  (apMode ? WiFi.softAPIP() : WiFi.localIP()).toString().c_str());

    xTaskCreatePinnedToCore(eyesTask, "EyesTask", 6144, NULL, 4, NULL, 1);
}

static void loopBody() {
    // Hold the TOUCH sensor for 5 s to forget the saved WiFi and return to setup mode
    forgetWifiLoop();

    // New network chosen in the app
    if (pendingConnect) { pendingConnect = false; connectToNewNetwork(); }

    // Normal reconnect logic (skipped while in setup mode)
    if (!apMode) {
        if (!wifiConnected && millis() - lastWiFiCheck > WIFI_RETRY_INTERVAL) {
            lastWiFiCheck = millis();
            if (WiFi.status() == WL_CONNECTED) {
                wifiConnected = true; WiFi.setSleep(false); cacheWakeAckAudio("Yes boss?");
            } else if (savedSsid.length() > 0) {
                WiFi.disconnect(); WiFi.begin(savedSsid.c_str(), savedPass.c_str());
            }
        }
        if (wifiConnected && WiFi.status() != WL_CONNECTED) wifiConnected = false;
    }

    if (appTriggerListen && !pipelineActive) { appTriggerListen = false; wakeTriggered = true; }

    if (wakeTriggered && !pipelineActive) {
        pipelineActive = true;
        broadcastStatus("listening");
        eyesOnWake();
        if (g_following) camStopFollow();
        if (WiFi.status() == WL_CONNECTED) {
            playWakeAck();
            recordAudio();
            executeVoicePipeline();
        } else {
            delay(1500); wakeTriggered = false; pipelineActive = false;
        }
        eyesOnConversationDone();
    }

    if (appTextPrompt.length() > 0 && !pipelineActive) {
        pipelineActive = true;
        broadcastStatus("thinking");
        eyesOnWake();
        String q = appTextPrompt; appTextPrompt = "";
        bool isVis = isVisualQuestion(q);
        broadcastTranscript("user", isVis ? "vision" : "text", q);
        if (isVis && g_following) camStopFollow();
        String a;
        if (tryAnswerDateTimeQuery(q, a)) {
            String ds = phoneAwareDateShort(), ts = phoneAwareTime();
            if (ts.length() > 0 && !appTimerActive) displayDateTimeOnOled(ds, ts);
        } else {
            a = isVis ? getGroqVisionResponse(q) : getGroqLLMResponse(q);
        }
        if (a.length() > 0) {
            String cleaned = cleanTextForTTS(a);
            broadcastTranscript("aura", isVis ? "vision" : "text", cleaned);
            speakInChunks(cleaned);
        }
        pipelineActive = false;
        eyesOnConversationDone();
        broadcastStatus("idle");
    }

    // (Removed) The old base64-over-WebSocket camera push blocked this loop and fought the
    // port-82 MJPEG stream for the camera. The app should use http://<ip>:82/stream only.

    max17048Read();
    touchLoop();
    timerTick();
    screenLoop();
}

// Eyes animation runs in its own task so camera / WiFi / voice work in loop() can't freeze it.
// It skips a frame whenever loop() is busy (e.g. during a voice conversation, where drawFace()
// owns the screen), exactly like the old code that did not animate while loop() was blocked.
static void eyesTask(void* param) {
    (void)param;
    for (;;) {
        if (displayMutex && xSemaphoreTake(displayMutex, pdMS_TO_TICKS(5)) == pdTRUE) {
            eyesLoop();
            xSemaphoreGive(displayMutex);
        }
        vTaskDelay(pdMS_TO_TICKS(15));   // ~60 updates/s max; RoboEyes limits itself to its own fps
    }
}

void loop() {
    xSemaphoreTake(displayMutex, portMAX_DELAY);
    loopBody();
    xSemaphoreGive(displayMutex);
    delay(10);   // outside the lock: this is the window the eyes task animates in
}