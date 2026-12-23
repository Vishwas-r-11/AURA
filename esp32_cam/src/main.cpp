#include <Arduino.h>
#include "esp_camera.h"

// AI-Thinker ESP32-CAM (OV3660/OV2640) pin configuration
#define CAM_PWDN       32
#define CAM_RESET      -1
#define CAM_XCLK        0
#define CAM_SIOD       26
#define CAM_SIOC       27
#define CAM_Y9         35
#define CAM_Y8         34
#define CAM_Y7         39
#define CAM_Y6         36
#define CAM_Y5         21
#define CAM_Y4         19
#define CAM_Y3         18
#define CAM_Y2          5
#define CAM_VSYNC      25
#define CAM_HREF       23
#define CAM_PCLK       22
#define CAM_LED         4

// ===================== SETTINGS =====================
#define LED_BRIGHTNESS     0                 // Flash LED (0-255), lower if it washes out close objects
#define CAM_FRAME_SIZE     FRAMESIZE_HD     // 640x480: clear for Groq, small enough to stay smooth
#define CAM_JPEG_QUALITY   10                // 0-63, lower = sharper but bigger frames
#define CAM_BRIGHTNESS     1                  // -2 to 2
#define CAM_CONTRAST       1                  // -2 to 2
#define CAM_SATURATION     0                  // -2 to 2, 0 = natural colors
#define CAM_SHARPNESS      1                  // -2 to 2
#define CAM_GAINCEILING    GAINCEILING_16X    // Limits auto-gain grain
#define CAM_NIGHT_MODE     0                  // 0 = off (keeps frame rate high)
// ====================================================

// Frame header: ASCII "FRM1"
const uint8_t MAGIC[4] = {0x46, 0x52, 0x4D, 0x31};

bool startCamera() {
  camera_config_t config = {};

  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = CAM_Y2;
  config.pin_d1 = CAM_Y3;
  config.pin_d2 = CAM_Y4;
  config.pin_d3 = CAM_Y5;
  config.pin_d4 = CAM_Y6;
  config.pin_d5 = CAM_Y7;
  config.pin_d6 = CAM_Y8;
  config.pin_d7 = CAM_Y9;
  config.pin_xclk = CAM_XCLK;
  config.pin_pclk = CAM_PCLK;
  config.pin_vsync = CAM_VSYNC;
  config.pin_href = CAM_HREF;
  config.pin_sccb_sda = CAM_SIOD;
  config.pin_sccb_scl = CAM_SIOC;
  config.pin_pwdn = CAM_PWDN;
  config.pin_reset = CAM_RESET;
  config.xclk_freq_hz = 16000000;        // 16 MHz works with your module
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size = CAM_FRAME_SIZE;
  config.jpeg_quality = CAM_JPEG_QUALITY;
  config.fb_count = 2;
  config.grab_mode = CAMERA_GRAB_LATEST; // Always send the newest frame, no backlog
  config.fb_location = CAMERA_FB_IN_PSRAM;

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("CAMERA_INIT_FAILED: 0x%x\n", err);
    return false;
  }

  sensor_t *s = esp_camera_sensor_get();
  if (s != nullptr) {
    s->set_brightness(s, CAM_BRIGHTNESS);
    s->set_contrast(s, CAM_CONTRAST);
    s->set_saturation(s, CAM_SATURATION);
    s->set_sharpness(s, CAM_SHARPNESS);
    s->set_hmirror(s, 1);   // Horizontal flip (mirror image)
    s->set_exposure_ctrl(s, 1);          // Auto exposure (AEC) on
    s->set_aec2(s, CAM_NIGHT_MODE);      // Night Mode off
    s->set_gain_ctrl(s, 1);              // Auto gain (AGC) on
    s->set_gainceiling(s, CAM_GAINCEILING);

    s->set_whitebal(s, 1);               // Auto white balance on
    s->set_awb_gain(s, 1);               // Advanced AWB on
    s->set_bpc(s, 1);                    // Black pixel correction
    s->set_wpc(s, 1);                    // White pixel correction
    s->set_lenc(s, 1);                   // Lens correction on
    s->set_dcw(s, 1);                    // Downsize correction on
  }

  Serial.println("CAMERA_INIT_OK");
  return true;
}

void setup() {
  Serial.begin(460800);
  delay(1000);

  ledcAttach(CAM_LED, 5000, 8);
  ledcWrite(CAM_LED, LED_BRIGHTNESS);

  if (!startCamera()) {
    Serial.println("CAMERA_FAILED");
    while (true) delay(1000);
  }
}

void loop() {
  camera_fb_t *fb = esp_camera_fb_get();
  if (fb == nullptr) {
    delay(5);
    return;
  }

  if (fb->format == PIXFORMAT_JPEG) {
    uint32_t len = fb->len;
    Serial.write(MAGIC, sizeof(MAGIC));           // Frame header
    Serial.write((uint8_t*)&len, 4);              // Length, little-endian
    Serial.write(fb->buf, fb->len);               // JPEG data
  }

  esp_camera_fb_return(fb);
  delay(1);   // Small pause only; the old 500 ms delay caused the lag
}