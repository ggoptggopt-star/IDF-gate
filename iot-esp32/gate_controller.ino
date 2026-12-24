/*
 ======================================================================================
  โครงงาน: Smart Gate Pass AI — ระบบเปิดไม้กั้นอัตโนมัติด้วย AI จดจำใบหน้าและ IoT
  สถานศึกษา: วิทยาลัยการอาชีพองครักษ์ (OICEC)
  สาขางานเทคโนโลยีธุรกิจดิจิทัล ระดับชั้น ปวส. 2 กลุ่ม 1
  คณะผู้จัดทำ: 1. นายอัครชา เปมะวิภาต  2. นายนัฐพล โหยหวล
  ครูที่ปรึกษา: ครูอรรถเมธ ตะโกนา, ครูธนพิสิษฐ์ ทาพา
 ======================================================================================
  เฟิร์มแวร์ควบคุมชุดไม้กั้นจำลอง (ESP32 Barrier Gate Controller v2.0)
  บอร์ดไมโครคอนโทรลเลอร์: ESP32 DevKit V1 (30 ขา, ชิป CP2102)

  รองรับระบบล่าสุด:
    - เชื่อมต่อ Wi-Fi ปกติ (STA) และสลับเป็น Standalone AP (OICEC_GATE_AP / 192.168.4.1) อัตโนมัติหากไม่มี Wi-Fi
    - รับคำสั่ง POST /gate/open?student_code=...&code=...&direction=exit|return
    - รับคำสั่ง POST /gate/deny?reason=... (บัซเซอร์เตือน 3 ครั้ง + ไฟแดงกะพริบ + LCD ACCESS DENIED)
    - รับคำสั่ง POST /gate/close และ GET /gate/status (คืนค่าระยะ HC-SR04 จริง)
    - แสดงผลบนจอ LCD 16x2 เป็นภาษาอังกฤษ/ตัวเลข 100% ป้องกันตัวอักษรภาษาไทยเพี้ยน

  [ผังการต่อขาพินบนบอร์ด ESP32 DevKit V1 - ครบทั้ง 7 ชิ้น]:
    1. เซอร์โวมอเตอร์ TowerPro SG90   -> สายส้ม (PWM) ต่อขา GPIO 13 (VCC 5V, GND)
    2. เซนเซอร์อัลตราโซนิก HC-SR04     -> Trig ต่อขา GPIO 5, Echo ต่อขา GPIO 18 (VCC 5V, GND)
    3. จอ LCD 16x2 I2C (1602A)        -> SDA ต่อขา GPIO 21, SCL ต่อขา GPIO 22 (VCC 5V, GND)
    4. ลำโพง Piezo Buzzer            -> ขาบวก (+) ต่อขา GPIO 19, ขาลบ (-) ต่อ GND
    5. ไฟ LED สถานะสีเขียว (Green)   -> ขาบวก (+) ต่อขา GPIO 25 (ผ่าน R 220 Ohm ลง GND)
    6. ไฟ LED สถานะสีแดง (Red)        -> ขาบวก (+) ต่อขา GPIO 26 (ผ่าน R 220 Ohm ลง GND)
    7. กล้องเว็บแคม USB Full HD      -> ต่อเข้าคอมพิวเตอร์ประมวลผล AI (128-D Face Recognition)
 ======================================================================================
*/

#include <WiFi.h>
#include <WebServer.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <ESP32Servo.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

// --- ตั้งค่าเครือข่าย Wi-Fi ภายในสถานศึกษา / จุดสาธิต ---
const char* ssid     = "OICEC_GATE_DEMO";       // เปลี่ยนเป็นชื่อ Wi-Fi ที่ใช้งาน
const char* password = "password1234";          // รหัสผ่าน Wi-Fi

// --- ตั้งค่า Cloud Sync (เชื่อมต่อกับเว็บจริงบน Vercel ได้จากทุกเครือข่าย Wi-Fi) ---
const bool CLOUD_SYNC_ENABLED   = true;
const char* CLOUD_BASE_URL      = "https://idf-gate.vercel.app";
const char* GATE_ID             = "gate1";
const char* GATE_SECRET         = "";           // เว้นว่างได้ (หรือตั้งให้ตรงกับ ESP32_GATE_SECRET บน Vercel)
const unsigned long CLOUD_POLL_INTERVAL_MS = 800; // ดึงคำสั่งใหม่ทุก 0.8 วินาที

// --- ตั้งค่า AP สำรอง (ทำงานอัตโนมัติหากเชื่อม Wi-Fi ด้านบนไม่ได้) ---
const char* apSsid     = "OICEC_GATE_AP";
const char* apPassword = "12345678";

// --- กำหนดขาพินอุปกรณ์ (Pin Assignment) ---
#define PIN_SERVO         13   // SG90 Servo PWM
#define PIN_TRIG           5   // HC-SR04 Trigger
#define PIN_ECHO          18   // HC-SR04 Echo
#define PIN_BUZZER        19   // Piezo Buzzer
#define PIN_LED_GREEN     25   // LED สีเขียว (ไม้กั้นเปิด)
#define PIN_LED_RED       26   // LED สีแดง (ไม้กั้นปิด)

// --- ตัวแปรและออบเจ็กต์ ---
Servo gateServo;
LiquidCrystal_I2C lcd(0x27, 16, 2); // จอ LCD 16x2 Address I2C มาตรฐาน 0x27
WebServer server(80);

int currentAngle = 0;               // 0 องศา = ปิด, 90 องศา = เปิด
bool isGateOpen = false;
bool isApMode = false;
unsigned long openTimestamp = 0;
unsigned long denyResetTimestamp = 0;
unsigned long lastCloudPollTimestamp = 0;
bool isShowingDeny = false;
const unsigned long AUTO_CLOSE_DELAY_MS = 4000; // ปิดอัตโนมัติหลังเปิด 4 วินาที

// ดึงค่า String จาก JSON แบบไม่ต้องลงไลบรารีเสริม
String extractJsonString(const String& json, const String& key) {
  String pattern = "\"" + key + "\":\"";
  int start = json.indexOf(pattern);
  if (start < 0) return "";
  start += pattern.length();
  int end = json.indexOf("\"", start);
  if (end < 0) return "";
  return json.substring(start, end);
}

// ช่วยตัดและจัดข้อความให้พอดีจอ LCD 16 ตัวอักษร (ASCII เท่านั้น)
String toLcdLine(String input) {
  String out = "";
  for (unsigned int i = 0; i < input.length() && out.length() < 16; i++) {
    char c = input.charAt(i);
    if (c >= 32 && c <= 126) {
      out += c;
    }
  }
  while (out.length() < 16) out += " ";
  return out;
}

void showLcdReady() {
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print(toLcdLine("SMART GATE PASS"));
  lcd.setCursor(0, 1);
  lcd.print(toLcdLine("GATE 1: READY"));
}

// ฟังก์ชันวัดระยะทางด้วยเซนเซอร์ HC-SR04 (หน่วย: เซนติเมตร)
long readUltrasonicDistanceCm() {
  digitalWrite(PIN_TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(PIN_TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_TRIG, LOW);

  long duration = pulseIn(PIN_ECHO, HIGH, 30000); // Timeout 30ms
  if (duration == 0) return 999; // หากไม่พบการสะท้อนกลับ
  return duration * 0.034 / 2;
}

// ฟังก์ชันส่งเสียงบี๊บแจ้งเตือน
void beep(int count, int delayMs) {
  for (int i = 0; i < count; i++) {
    digitalWrite(PIN_BUZZER, HIGH);
    delay(delayMs);
    digitalWrite(PIN_BUZZER, LOW);
    if (i < count - 1) delay(delayMs);
  }
}

// ฟังก์ชันสั่งเปิดไม้กั้น (ยกขึ้น 90 องศา) รองรับทิศทาง EXIT / RETURN อัตโนมัติ
void openGate(String studentCode, String requestCode, String direction) {
  isShowingDeny = false;
  openTimestamp = millis();

  if (!isGateOpen) {
    Serial.println("[GATE] Command Received: OPEN GATE (" + direction + ")");
    isGateOpen = true;

    // 1. ควบคุมไฟสถานะ: แดงดับ, เขียวติด
    digitalWrite(PIN_LED_RED, LOW);
    digitalWrite(PIN_LED_GREEN, HIGH);

    // 2. ส่งเสียงบี๊บ 1 ครั้ง
    beep(1, 100);

    // 3. ขับเซอร์โวมอเตอร์ยกแขนกั้นขึ้น 90 องศา
    gateServo.write(90);
    currentAngle = 90;
  }

  // 4. แสดงผลบนจอ LCD 16x2 (ภาษาอังกฤษ/ตัวเลข ป้องกันภาษาไทยเพี้ยน)
  String dirTag = (direction == "return") ? "RET : " : "EXIT: ";
  String line1 = dirTag + (studentCode.length() > 0 ? studentCode : "PASS OK");
  String line2 = (requestCode.length() > 0 ? requestCode : "#GP-2569") + " OK";

  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print(toLcdLine(line1));
  lcd.setCursor(0, 1);
  lcd.print(toLcdLine(line2));
}

// ฟังก์ชันแจ้งเตือนเมื่อสแกนไม่ผ่าน / ไม่มีคำร้องอนุมัติ
void denyGate(String reason) {
  Serial.println("[GATE] ACCESS DENIED: " + reason);
  isShowingDeny = true;
  denyResetTimestamp = millis() + 3000;

  // แสดงข้อความบน LCD
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print(toLcdLine("ACCESS DENIED"));
  lcd.setCursor(0, 1);
  lcd.print(toLcdLine(reason.length() > 0 ? reason : "NO ACTIVE PASS"));

  // กะพริบไฟแดง + บัซเซอร์เตือน 3 ครั้ง
  for (int i = 0; i < 3; i++) {
    digitalWrite(PIN_LED_RED, LOW);
    digitalWrite(PIN_BUZZER, HIGH);
    delay(90);
    digitalWrite(PIN_LED_RED, HIGH);
    digitalWrite(PIN_BUZZER, LOW);
    if (i < 2) delay(90);
  }
}

// ฟังก์ชันสั่งปิดไม้กั้น (พับลง 0 องศา)
void closeGate() {
  // ตรวจสอบ Safety Sensor (HC-SR04) ป้องกันไม้กั้นตีสิ่งกีดขวาง
  long dist = readUltrasonicDistanceCm();
  if (dist < 12) {
    Serial.println("[SAFETY HOLD] Object detected under gate (" + String(dist) + " cm) - Hold open!");
    openTimestamp = millis(); // หน่วงเวลาต่อไปอีก
    return;
  }

  Serial.println("[GATE] Closing gate...");
  isGateOpen = false;
  isShowingDeny = false;

  // 1. ขับเซอร์โวมอเตอร์พับแขนกั้นลง 0 องศา
  gateServo.write(0);
  currentAngle = 0;

  // 2. ควบคุมไฟสถานะ: เขียวดับ, แดงติด
  digitalWrite(PIN_LED_GREEN, LOW);
  digitalWrite(PIN_LED_RED, HIGH);

  // 3. แสดงผลบนจอ LCD สถานะพร้อม
  showLcdReady();
}

void sendCorsHeaders() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type");
}

void handleOptions() {
  sendCorsHeaders();
  server.send(204);
}

// --- HTTP API Handlers ---
void handleRoot() {
  String ipStr = isApMode ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
  String html = "<html><head><meta charset='utf-8'><title>Smart Gate Pass AI - ESP32</title></head>";
  html += "<body style='font-family:sans-serif; text-align:center; padding:20px;'>";
  html += "<h2>วิทยาลัยการอาชีพองครักษ์ (OICEC)</h2>";
  html += "<h3>ESP32 Barrier Gate Controller v2.0</h3>";
  html += "<p>โหมดเครือข่าย: <b>" + String(isApMode ? "AP Mode (OICEC_GATE_AP)" : "Wi-Fi STA") + " (" + ipStr + ")</b></p>";
  html += "<p>สถานะไม้กั้น: <b>" + String(isGateOpen ? "OPEN (90°)" : "CLOSED (0°)") + "</b></p>";
  html += "<p>ระยะอัลตราโซนิก: <b>" + String(readUltrasonicDistanceCm()) + " cm</b></p>";
  html += "<p><button onclick=\"fetch('/gate/open?student_code=TEST&code=DEMO&direction=exit',{method:'POST'}).then(()=>location.reload())\" style='padding:10px 20px; font-size:16px;'>ทดสอบเปิดไม้กั้น</button> ";
  html += "<button onclick=\"fetch('/gate/deny?reason=TEST+DENY',{method:'POST'})\" style='padding:10px 20px; font-size:16px;'>ทดสอบแจ้งเตือนไม่ผ่าน</button></p>";
  html += "</body></html>";
  server.send(200, "text/html", html);
}

void handleGateOpenApi() {
  sendCorsHeaders();
  String studentCode = server.hasArg("student_code") ? server.arg("student_code") : (server.hasArg("name") ? server.arg("name") : "PASS");
  String code = server.hasArg("code") ? server.arg("code") : "#GP-2569";
  String direction = server.hasArg("direction") ? server.arg("direction") : "exit";

  openGate(studentCode, code, direction);
  server.send(200, "application/json", "{\"success\":true,\"state\":\"open\",\"angle\":90,\"direction\":\"" + direction + "\"}");
}

void handleGateDenyApi() {
  sendCorsHeaders();
  String reason = server.hasArg("reason") ? server.arg("reason") : "NO ACTIVE PASS";
  denyGate(reason);
  server.send(200, "application/json", "{\"success\":true,\"state\":\"denied\"}");
}

void handleGateCloseApi() {
  sendCorsHeaders();
  closeGate();
  server.send(200, "application/json", "{\"success\":true,\"state\":\"closed\",\"angle\":0}");
}

void handleGateStatusApi() {
  sendCorsHeaders();
  long dist = readUltrasonicDistanceCm();
  String ipStr = isApMode ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
  String json = "{\"success\":true,\"is_open\":" + String(isGateOpen ? "true" : "false") +
                ",\"angle\":" + String(currentAngle) +
                ",\"distance_cm\":" + String(dist) +
                ",\"mode\":\"" + String(isApMode ? "AP" : "STA") + "\"" +
                ",\"ip\":\"" + ipStr + "\"}";
  server.send(200, "application/json", json);
}

// --- ฟังก์ชัน Setup ---
void setup() {
  Serial.begin(115200);
  Serial.println("\n--- Smart Gate Pass AI - OICEC ESP32 v2.0 Starting ---");

  // กำหนดโหมดขาพิน
  pinMode(PIN_TRIG, OUTPUT);
  pinMode(PIN_ECHO, INPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_LED_GREEN, OUTPUT);
  pinMode(PIN_LED_RED, OUTPUT);

  // สถานะเริ่มต้น: ไฟแดงติด, ไฟเขียวดับ, บัซเซอร์เงียบ
  digitalWrite(PIN_LED_RED, HIGH);
  digitalWrite(PIN_LED_GREEN, LOW);
  digitalWrite(PIN_BUZZER, LOW);

  // ตั้งค่าเซอร์โวมอเตอร์ SG90
  gateServo.setPeriodHertz(50);          // มาตรฐาน Servo 50Hz
  gateServo.attach(PIN_SERVO, 500, 2400); // 500us - 2400us pulse
  gateServo.write(0);                     // ปิดไม้กั้นแนวนอน

  // ตั้งค่าจอ LCD 16x2 I2C
  Wire.begin(21, 22); // SDA = GPIO 21, SCL = GPIO 22
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print(toLcdLine("SMART GATE PASS"));
  lcd.setCursor(0, 1);
  lcd.print(toLcdLine("CONNECTING WIFI"));

  // เชื่อมต่อ Wi-Fi ปกติ (STA)
  WiFi.mode(WIFI_STA);
  WiFi.begin(ssid, password);
  int retry = 0;
  while (WiFi.status() != WL_CONNECTED && retry < 20) {
    delay(500);
    Serial.print(".");
    retry++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    isApMode = false;
    Serial.println("\n[WIFI] Connected! IP Address: " + WiFi.localIP().toString());
    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print(toLcdLine("IP:" + WiFi.localIP().toString()));
    lcd.setCursor(0, 1);
    lcd.print(toLcdLine("GATE 1: READY"));
    beep(2, 80); // เสียงพร้อมทำงาน
  } else {
    // สลับเป็น Standalone AP Mode อัตโนมัติกรณีไม่มี Wi-Fi
    isApMode = true;
    Serial.println("\n[WIFI] Connect Failed. Running in Standalone AP mode.");
    WiFi.mode(WIFI_AP);
    WiFi.softAP(apSsid, apPassword);
    Serial.println("[AP] SSID: " + String(apSsid) + " | IP: " + WiFi.softAPIP().toString());
    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print(toLcdLine("AP:OICEC_GATE_AP"));
    lcd.setCursor(0, 1);
    lcd.print(toLcdLine("IP:192.168.4.1"));
    beep(3, 60);
  }

  // กำหนด Web Server Endpoints + CORS Preflight
  server.on("/", HTTP_GET, handleRoot);
  server.on("/gate/open", HTTP_POST, handleGateOpenApi);
  server.on("/gate/open", HTTP_OPTIONS, handleOptions);
  server.on("/gate/deny", HTTP_POST, handleGateDenyApi);
  server.on("/gate/deny", HTTP_OPTIONS, handleOptions);
  server.on("/gate/close", HTTP_POST, handleGateCloseApi);
  server.on("/gate/close", HTTP_OPTIONS, handleOptions);
  server.on("/gate/status", HTTP_GET, handleGateStatusApi);
  server.on("/gate/status", HTTP_OPTIONS, handleOptions);
  server.begin();
  Serial.println("[SERVER] HTTP REST Server started on port 80");
}

// ฟังก์ชันดึงคำสั่งจาก Cloud Server (Vercel) พร้อมส่ง Heartbeat + ระยะ HC-SR04
void pollCloudCommand() {
  if (!CLOUD_SYNC_ENABLED || isApMode || WiFi.status() != WL_CONNECTED) return;

  long dist = readUltrasonicDistanceCm();
  String url = String(CLOUD_BASE_URL) + "/api/gate/cloud-command?gate_id=" + String(GATE_ID) +
               "&distance_cm=" + String(dist) +
               "&is_open=" + String(isGateOpen ? "1" : "0") +
               "&ip=" + WiFi.localIP().toString();
  if (strlen(GATE_SECRET) > 0) {
    url += "&secret=" + String(GATE_SECRET);
  }

  WiFiClientSecure client;
  client.setInsecure(); // ใช้ HTTPS บน Vercel โดยไม่ต้องฝัง Root CA

  HTTPClient http;
  http.setTimeout(3000);
  if (http.begin(client, url)) {
    int httpCode = http.GET();
    if (httpCode == 200) {
      String payload = http.getString();
      if (payload.indexOf("\"hasCommand\":true") >= 0) {
        String cmd = extractJsonString(payload, "command");
        if (cmd == "open") {
          String studentCode = extractJsonString(payload, "student_code");
          String reqCode = extractJsonString(payload, "code");
          String direction = extractJsonString(payload, "direction");
          openGate(studentCode, reqCode, direction);
        } else if (cmd == "deny") {
          String reason = extractJsonString(payload, "reason");
          denyGate(reason);
        } else if (cmd == "close") {
          closeGate();
        }
      }
    }
    http.end();
  }
}

// --- ฟังก์ชัน Loop ---
void loop() {
  server.handleClient();

  // ดึงคำสั่งจาก Cloud (Vercel) เป็นระยะเมื่อต่อ Wi-Fi ปกติ
  if (CLOUD_SYNC_ENABLED && !isApMode && WiFi.status() == WL_CONNECTED &&
      (millis() - lastCloudPollTimestamp >= CLOUD_POLL_INTERVAL_MS)) {
    lastCloudPollTimestamp = millis();
    pollCloudCommand();
  }

  // ตรวจสอบระบบนับถอยหลังปิดไม้กั้นอัตโนมัติ (Auto-close timer)
  if (isGateOpen && (millis() - openTimestamp >= AUTO_CLOSE_DELAY_MS)) {
    closeGate();
  }

  // คืนค่าจอ LCD หลังแสดง ACCESS DENIED ครบ 3 วินาที
  if (isShowingDeny && !isGateOpen && (millis() >= denyResetTimestamp)) {
    isShowingDeny = false;
    showLcdReady();
  }

  delay(10);
}
