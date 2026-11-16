import swaggerJsdoc from "swagger-jsdoc";

const fullSpec = swaggerJsdoc({
  definition: {
    openapi: "3.0.3",
    info: { title: "Smart Home API", version: "0.1.0", description: "Backend Nhà thông minh" },
    servers: [{ url: "/api" }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      },
      schemas: {
        User: {
          type: "object",
          properties: {
            _id: { type: "string", example: "00000000-0000-4000-8000-000000000001" },
            username: { type: "string", example: "admin" },
            full_name: { type: "string", example: "Quản trị viên" },
            telegram_chat_id: { type: "string", nullable: true },
            role: { type: "string", enum: ["admin", "user", "developer"] },
            is_deleted: { type: "boolean" },
            created_at: { type: "string", format: "date-time" },
          },
        },
        ComponentModelInput: {
          type: "object",
          required: ["name", "driver", "kind", "metric", "unit", "range"],
          properties: {
            name: { type: "string", example: "fan-dc", description: "Chữ thường, số, dấu '-'; unique; là tên feed" },
            label: { type: "string", example: "Động cơ quạt mini DC" },
            description: { type: "string", example: "Động cơ DC mini điều khiển tốc độ bằng PWM, cần tối thiểu 30% để quay", description: "Mô tả linh kiện" },
            driver: { type: "string", example: "pwm_percent", description: "Tên driver trên firmware (dht20_temp, dht20_hum, analog_percent, pwm_percent, servo_angle…)" },
            kind: { type: "string", enum: ["sensor", "actuator"] },
            metric: { type: "string", example: "fan_speed" },
            unit: { type: "string", example: "%" },
            range: {
              type: "object",
              required: ["min", "max"],
              properties: { min: { type: "number", example: 0 }, max: { type: "number", example: 100 } },
            },
            min_start: { type: "number", nullable: true, example: 30 },
            type: { type: "string", enum: ["slider", "switch"], nullable: true, description: "Chỉ dùng cho actuator" },
          },
        },
        ComponentModel: {
          allOf: [
            { type: "object", properties: { _id: { type: "string", example: "00000000-0000-4000-8000-000000000204" } } },
            { $ref: "#/components/schemas/ComponentModelInput" },
          ],
        },
        PlaceInput: {
          type: "object",
          required: ["name", "type"],
          properties: {
            name: { type: "string", example: "Phòng khách" },
            type: { type: "string", enum: ["home", "floor", "room", "zone"] },
            parent_id: { type: "string", nullable: true, description: "Bắt buộc với floor / room / zone; home thì bỏ trống" },
            url_img: { type: "string", nullable: true, example: "/img/places/living.png" },
            order: { type: "number", description: "Thứ tự giữa các vị trí cùng cha; bỏ trống thì xếp cuối" },
            user_id: { type: "string", description: "Chỉ admin: tạo cho người dùng khác" },
          },
        },
        Place: {
          allOf: [
            {
              type: "object",
              properties: {
                _id: { type: "string" },
                user_id: { type: "string", nullable: true },
                parent_id: { type: "string", nullable: true },
                ancestors: { type: "array", items: { type: "string" }, description: "Từ gốc đến cha, hệ thống tự tính" },
              },
            },
            { $ref: "#/components/schemas/PlaceInput" },
          ],
        },
        PlaceNode: {
          allOf: [
            { $ref: "#/components/schemas/Place" },
            { type: "object", properties: { children: { type: "array", items: { type: "object" } } } },
          ],
        },
        DeviceTypeInput: {
          type: "object",
          required: ["name"],
          properties: {
            name: { type: "string", example: "Quạt", description: "Duy nhất" },
            url_img: { type: "string", nullable: true, example: "/img/types/fan.png" },
          },
        },
        DeviceType: {
          allOf: [
            { type: "object", properties: { _id: { type: "string", example: "00000000-0000-4000-8000-000000000101" } } },
            { $ref: "#/components/schemas/DeviceTypeInput" },
          ],
        },
        DeviceModelInput: {
          type: "object",
          required: ["name", "type_id", "components"],
          properties: {
            name: { type: "string", example: "Quạt thông minh", description: "Tên mẫu, duy nhất" },
            description: { type: "string", example: "Quạt mini DC có cảm biến nhiệt độ và đèn LED, điều khiển qua nút A/B", description: "Mô tả mẫu" },
            type_id: { type: "string", example: "00000000-0000-4000-8000-000000000101" },
            url_img: { type: "string", nullable: true, example: "/img/devices/fan.png" },
            buttons: { type: "string", nullable: true, example: "led", description: "Tên model actuator mà nút A/B điều khiển; phải có trong components" },
            components: {
              type: "array",
              minItems: 1,
              items: { type: "string" },
              example: ["00000000-0000-4000-8000-000000000204", "00000000-0000-4000-8000-000000000201", "00000000-0000-4000-8000-000000000205"],
              description: "Id các model linh kiện (collection component_models), vd fan-dc, dht20-temp, led",
            },
          },
        },
        DeviceModel: {
          allOf: [
            {
              type: "object",
              properties: {
                _id: { type: "string" },
                created_at: { type: "string", format: "date-time" },
                updated_at: { type: "string", format: "date-time" },
              },
            },
            { $ref: "#/components/schemas/DeviceModelInput" },
          ],
        },
        DeviceModelDetail: {
          allOf: [
            { $ref: "#/components/schemas/DeviceModel" },
            {
              type: "object",
              properties: {
                components: { type: "array", items: { $ref: "#/components/schemas/ComponentModel" }, description: "Thông tin đầy đủ từng loại linh kiện, theo thứ tự trong mẫu" },
              },
            },
          ],
        },
        DeviceModelExport: {
          type: "object",
          description: "Một khóa duy nhất \"Hãy đặt tên\" – developer đổi thành tên thiết bị trong firmware (vd fan)",
          properties: {
            "Hãy đặt tên": {
              type: "object",
              properties: {
                id: { type: "string", example: "Nhập Id thiết bị của bạn", description: "Chữ nhắc, developer điền id thiết bị thật" },
                buttons: { type: "string", example: "Nhập Model bạn cần điều khiển trên mạch", description: "Chữ nhắc, developer điền tên model actuator mà nút A/B điều khiển (vd led)" },
                components: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      model: { type: "string", example: "fan-dc" },
                      modelId: { type: "string", example: "00000000-0000-4000-8000-000000000204" },
                      driver: { type: "string", example: "pwm_percent" },
                      pin: { type: "string", nullable: true, example: null },
                    },
                  },
                },
              },
            },
          },
        },
        DataHistory: {
          type: "object",
          properties: {
            deviceId: { type: "string" },
            count: { type: "integer" },
            items: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  ts: { type: "string", format: "date-time" },
                  componentModelId: { type: "string", example: "00000000-0000-4000-8000-000000000201" },
                  value: { type: "number", example: 29.5 },
                },
              },
            },
          },
        },
        ControlHistory: {
          type: "object",
          properties: {
            deviceId: { type: "string" },
            count: { type: "integer" },
            items: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  ts: { type: "string", format: "date-time" },
                  componentModelId: { type: "string", example: "00000000-0000-4000-8000-000000000204" },
                  mode: { type: "string", enum: ["on", "off"] },
                  val: { type: "number", example: 60 },
                  source: { type: "string", enum: ["command", "button"] },
                },
              },
            },
          },
        },
        LatestValues: {
          type: "object",
          properties: {
            deviceId: { type: "string" },
            components: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  componentModel: { $ref: "#/components/schemas/ComponentModel" },
                  data: {
                    type: "object",
                    nullable: true,
                    properties: { value: { type: "number" }, ts: { type: "string", format: "date-time" } },
                  },
                  control: {
                    type: "object",
                    nullable: true,
                    properties: {
                      mode: { type: "string", enum: ["on", "off"] },
                      val: { type: "number" },
                      source: { type: "string", enum: ["command", "button"] },
                      ts: { type: "string", format: "date-time" },
                    },
                  },
                  lastUpdate: { type: "string", format: "date-time", nullable: true },
                },
              },
            },
          },
        },
        DeviceOnlineStatus: {
          type: "object",
          properties: {
            deviceId: { type: "string" },
            online: { type: "boolean", description: "true nếu có tin trong vòng 1 phút" },
            last_seen: { type: "string", format: "date-time", nullable: true },
            seconds_since_last_seen: { type: "integer", nullable: true, description: "Số giây từ gói tin cuối đến hiện tại" },
            offline_after_seconds: { type: "integer", example: 60 },
          },
        },
        UploadedImage: {
          type: "object",
          properties: {
            key: { type: "string", example: "places/2d4f6c1e-0b1a-4c52-9c1d-1f6a5d3b7e90.png" },
            url: { type: "string", example: "/api/uploads/images/places/2d4f6c1e-0b1a-4c52-9c1d-1f6a5d3b7e90.png", description: "Đặt vào url_img" },
            contentType: { type: "string", example: "image/png" },
            size: { type: "integer", description: "Số byte" },
          },
        },
        CommandInput: {
          type: "object",
          required: ["mode"],
          properties: {
            componentModelId: { type: "string", description: "Id loại linh kiện (actuator). Dùng một trong hai: componentModelId hoặc model" },
            model: { type: "string", example: "fan-dc", description: "Tên loại linh kiện" },
            mode: { type: "string", enum: ["on", "off"] },
            val: { type: "number", example: 60, description: "Mức khi bật; bỏ trống nếu tắt hoặc là công tắc" },
          },
        },
        Command: {
          type: "object",
          properties: {
            _id: { type: "string" },
            device_id: { type: "string" },
            component_model_id: { type: "string" },
            source: { type: "string", enum: ["dashboard", "automation", "schedule", "voice", "button"], example: "dashboard" },
            payload: {
              type: "object",
              properties: { mode: { type: "string", enum: ["on", "off"] }, val: { type: "number", example: 60 } },
            },
            topic: { type: "string", example: "tuanvip069_downstream/feeds/00000000-0000-4000-8000-000000000401" },
            issued_by: { type: "string", nullable: true },
            sent_at: { type: "string", format: "date-time" },
            online: { type: "boolean", description: "Thiết bị có đang online lúc gửi (lệnh vẫn được gửi dù offline)" },
          },
        },
        CommandHistory: {
          type: "object",
          properties: {
            deviceId: { type: "string" },
            count: { type: "integer" },
            items: { type: "array", items: { $ref: "#/components/schemas/Command" } },
          },
        },
        AutomationAction: {
          type: "object",
          required: ["mode"],
          description: "Lệnh gửi khi kích hoạt (kiểm tra như POST /devices/{id}/commands)",
          properties: {
            component_model_id: { type: "string", description: "Id actuator của thiết bị. Dùng một trong hai: component_model_id hoặc model" },
            model: { type: "string", example: "fan-dc", description: "Tên actuator" },
            mode: { type: "string", enum: ["on", "off"] },
            val: { type: "number", example: 70, description: "Mức khi bật; bỏ trống nếu tắt hoặc là công tắc" },
          },
        },
        ThresholdRuleInput: {
          type: "object",
          required: ["operator", "threshold", "action"],
          properties: {
            name: { type: "string", example: "Nóng thì bật quạt", description: "Bỏ trống thì tự đặt" },
            enabled: { type: "boolean", default: true },
            sensor_model_id: { type: "string", description: "Id cảm biến của thiết bị. Dùng một trong hai: sensor_model_id hoặc sensor" },
            sensor: { type: "string", example: "dht20-temp", description: "Tên cảm biến" },
            operator: { type: "string", enum: [">", ">=", "<", "<="], example: ">=" },
            threshold: { type: "number", example: 30 },
            cooldown_seconds: { type: "number", default: 60, description: "Khoảng cách tối thiểu giữa hai lần kích hoạt" },
            action: { $ref: "#/components/schemas/AutomationAction" },
          },
        },
        ThresholdRule: {
          type: "object",
          properties: {
            _id: { type: "string" },
            device_id: { type: "string" },
            name: { type: "string" },
            enabled: { type: "boolean" },
            sensor_model_id: { type: "string" },
            operator: { type: "string", enum: [">", ">=", "<", "<="] },
            threshold: { type: "number" },
            action: {
              type: "object",
              properties: { component_model_id: { type: "string" }, mode: { type: "string", enum: ["on", "off"] }, val: { type: "number" } },
            },
            cooldown_seconds: { type: "number" },
            last_state: { type: "boolean", description: "Điều kiện có đúng ở lần đo trước" },
            last_triggered_at: { type: "string", format: "date-time", nullable: true },
            created_at: { type: "string", format: "date-time" },
          },
        },
        ScheduleInput: {
          type: "object",
          required: ["time", "action"],
          properties: {
            name: { type: "string", example: "Tắt quạt buổi sáng" },
            enabled: { type: "boolean", default: true },
            time: { type: "string", example: "07:30", description: "HH:mm, giờ địa phương" },
            days: { type: "array", items: { type: "integer", minimum: 0, maximum: 6 }, example: [1, 2, 3, 4, 5], description: "0 = Chủ nhật … 6 = Thứ bảy; rỗng = mọi ngày" },
            action: { $ref: "#/components/schemas/AutomationAction" },
          },
        },
        Schedule: {
          type: "object",
          properties: {
            _id: { type: "string" },
            device_id: { type: "string" },
            name: { type: "string" },
            enabled: { type: "boolean" },
            time: { type: "string", example: "07:30" },
            days: { type: "array", items: { type: "integer" } },
            action: {
              type: "object",
              properties: { component_model_id: { type: "string" }, mode: { type: "string", enum: ["on", "off"] }, val: { type: "number" } },
            },
            last_run_at: { type: "string", format: "date-time", nullable: true },
            created_at: { type: "string", format: "date-time" },
          },
        },
        DeviceCreateInput: {
          type: "object",
          required: ["device_model_id"],
          properties: {
            device_model_id: { type: "string", description: "Mẫu thiết bị cần nhân bản" },
            quantity: { type: "integer", minimum: 1, maximum: 50, default: 1, description: "Số bản sao muốn tạo" },
            owner_id: { type: "string", description: "Gán sẵn chủ sở hữu (tùy chọn)" },
            place_id: { type: "string", description: "Gán sẵn phòng (tùy chọn)" },
          },
        },
        DeviceInput: {
          type: "object",
          properties: {
            device_name: { type: "string", example: "Quạt thông minh" },
            type_id: { type: "string", example: "00000000-0000-4000-8000-000000000101" },
            place_id: { type: "string", nullable: true, example: "00000000-0000-4000-8000-000000000303" },
            owner_id: { type: "string", nullable: true },
            shared_with: { type: "array", items: { type: "string" }, description: "Danh sách user_id được chia sẻ" },
            url_img: { type: "string", nullable: true, example: "/img/devices/fan.png" },
            mode: { type: "string", enum: ["custom", "on", "off"], default: "custom" },
            order: { type: "number", default: 0 },
            buttons: { type: "string", nullable: true, example: "led", description: "Tên model actuator mà nút A/B điều khiển; null = tắt nút" },
          },
        },
        Device: {
          allOf: [
            {
              type: "object",
              properties: {
                _id: { type: "string" },
                device_model_id: { type: "string", nullable: true, description: "Mẫu được nhân bản; null với thiết bị cũ" },
                registration_code: { type: "string", example: "ABCD2345", description: "Chỉ admin/developer thấy" },
                online: { type: "boolean", description: "Có trong /devices/mine và /places/{id}/devices: có tin trong vòng 1 phút" },
                registered_at: { type: "string", format: "date-time", nullable: true },
                status: { type: "integer", enum: [0, 1, 2], description: "0 offline, 1 online, 2 mất phản hồi" },
                last_seen: { type: "string", format: "date-time", nullable: true },
                offline_alert_id: { type: "string", nullable: true },
                created_at: { type: "string", format: "date-time" },
                updated_at: { type: "string", format: "date-time" },
              },
            },
            { $ref: "#/components/schemas/DeviceInput" },
          ],
        },
        AuthResponse: {
          type: "object",
          properties: {
            accessToken: { type: "string" },
            user: { $ref: "#/components/schemas/User" },
          },
        },
      },
    },
  },
  apis: ["./src/routes/*.js"],
});

// Tách spec theo từng nhóm (tag) để Swagger UI hiển thị mỗi nhóm một trang
export const swaggerGroups = ["Auth", "Users", "Places", "ComponentModels", "Types", "DeviceModels", "Devices", "Telemetry", "Commands", "Automation", "Alerts", "Admin", "Images"];

export function specForTag(tag) {
  const paths = {};
  for (const [path, ops] of Object.entries(fullSpec.paths)) {
    const kept = Object.fromEntries(
      Object.entries(ops).filter(([, op]) => op.tags?.includes(tag))
    );
    if (Object.keys(kept).length) paths[path] = kept;
  }
  return { ...fullSpec, info: { ...fullSpec.info, title: `Smart Home API – ${tag}` }, paths };
}
