import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.*;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;

// 1. Encapsulated Model Class (OOP Principle)
class Sighting {
    private String id;
    private String observerName;
    private String observerRole;
    private String speciesName;
    private String category;
    private String status;
    private String count;
    private String zone;
    private String dateISO;
    private String notes;
    private String approvalState; // "PENDING" or "APPROVED"

    public Sighting(String id, String observerName, String observerRole, String speciesName,
                    String category, String status, String count, String zone,
                    String dateISO, String notes, String approvalState) {
        this.id = id;
        this.observerName = observerName;
        this.observerRole = observerRole;
        this.speciesName = speciesName;
        this.category = category;
        this.status = status;
        this.count = count;
        this.zone = zone;
        this.dateISO = dateISO;
        this.notes = notes;
        this.approvalState = approvalState;
    }

    public String getId() { return id; }
    public String getApprovalState() { return approvalState; }
    public void setApprovalState(String approvalState) { this.approvalState = approvalState; }

    public String toJson() {
        return String.format(
            "{\"id\":\"%s\",\"observerName\":\"%s\",\"observerRole\":\"%s\",\"speciesName\":\"%s\"," +
            "\"category\":\"%s\",\"status\":\"%s\",\"count\":\"%s\",\"zone\":\"%s\"," +
            "\"dateISO\":\"%s\",\"notes\":\"%s\",\"approvalState\":\"%s\"}",
            esc(id), esc(observerName), esc(observerRole), esc(speciesName),
            esc(category), esc(status), esc(count), esc(zone),
            esc(dateISO), esc(notes), esc(approvalState)
        );
    }

    private String esc(String s) {
        return s == null ? "" : s
                .replace("\\", "\\\\")
                .replace("\"", "\\\"")
                .replace("\r", "\\r")
                .replace("\n", "\\n")
                .replace("\t", "\\t");
    }
}

// 2. Main Server & In-Memory + File Repository
public class WildTrackServer {
    private static final List<Sighting> sightings = new ArrayList<>();
    private static int idCounter = 8950;

    public static void main(String[] args) throws IOException {
        // Seed initial verified records
        sightings.add(new Sighting("#WT-8941", "Arjun Nair", "Ranger", "Bengal Tiger",
                "Mammal", "EN", "2 observed", "Zone A — Core Reserve", "2026-11-25",
                "Spotted near watering hole moving north.", "APPROVED"));
        sightings.add(new Sighting("#WT-8942", "Meera Rao", "Ecologist", "Indian Leopard",
                "Mammal", "VU", "1 observed", "Zone B — Kabini Edge", "2026-11-26",
                "Resting on teak branch at dusk.", "APPROVED"));

        HttpServer server = HttpServer.create(new InetSocketAddress(8080), 0);

        // API 1: Get all sightings (GET /api/sightings)
        server.createContext("/api/sightings", exchange -> {
            if ("GET".equalsIgnoreCase(exchange.getRequestMethod())) {
                StringBuilder json = new StringBuilder("[");
                for (int i = 0; i < sightings.size(); i++) {
                    json.append(sightings.get(i).toJson());
                    if (i < sightings.size() - 1) json.append(",");
                }
                json.append("]");
                sendResponse(exchange, 200, "application/json", json.toString());
            } else if ("POST".equalsIgnoreCase(exchange.getRequestMethod())) {
                // API 2: Add new pending sighting (POST /api/sightings)
                Map<String, String> params = parseFormBody(exchange);
                String newId = "#WT-" + (++idCounter);
                Sighting s = new Sighting(
                    newId,
                    params.getOrDefault("observerName", "Field Observer"),
                    params.getOrDefault("observerRole", "Ranger"),
                    params.getOrDefault("speciesName", "Unknown Species"),
                    params.getOrDefault("category", "Mammal"),
                    params.getOrDefault("conservationStatus", "VU"),
                    params.getOrDefault("animalCount", "1") + " observed",
                    params.getOrDefault("forestZone", "Zone A"),
                    params.getOrDefault("sightingDate", "2026-11-29"),
                    params.getOrDefault("observationNotes", "Submitted via web portal."),
                    "PENDING"
                );
                sightings.add(0, s);
                saveBackupFile();
                sendResponse(exchange, 201, "application/json", s.toJson());
            } else {
                sendResponse(exchange, 405, "text/plain", "Method Not Allowed");
            }
        });

        // API 3: Approve or Reject a sighting (POST /api/moderate)
        server.createContext("/api/moderate", exchange -> {
            if ("POST".equalsIgnoreCase(exchange.getRequestMethod())) {
                Map<String, String> params = parseFormBody(exchange);
                String targetId = params.get("id");
                String action = params.get("action"); // "approved" or "rejected"

                Iterator<Sighting> it = sightings.iterator();
                while (it.hasNext()) {
                    Sighting s = it.next();
                    if (s.getId().equals(targetId)) {
                        if ("approved".equalsIgnoreCase(action)) {
                            s.setApprovalState("APPROVED");
                        } else {
                            it.remove();
                        }
                        break;
                    }
                }
                saveBackupFile();
                sendResponse(exchange, 200, "application/json", "{\"status\":\"ok\"}");
            } else {
                sendResponse(exchange, 405, "text/plain", "Method Not Allowed");
            }
        });

        // Serve Frontend HTML/JS/CSS files directly from sibling ../frontend folder
        Path frontendRoot = Path.of("..", "frontend").normalize();
        server.createContext("/", exchange -> {
            String reqPath = exchange.getRequestURI().getPath();
            if ("/".equals(reqPath)) reqPath = "/index.html";
            Path filePath = frontendRoot.resolve(reqPath.substring(1)).normalize();

            if (filePath.startsWith(frontendRoot) && Files.exists(filePath) && !Files.isDirectory(filePath)) {
                String mime = reqPath.endsWith(".js") ? "application/javascript"
                            : reqPath.endsWith(".css") ? "text/css" : "text/html";
                byte[] bytes = Files.readAllBytes(filePath);
                exchange.getResponseHeaders().set("Content-Type", mime + "; charset=UTF-8");
                exchange.sendResponseHeaders(200, bytes.length);
                try (OutputStream os = exchange.getResponseBody()) { os.write(bytes); }
            } else {
                sendResponse(exchange, 404, "text/plain", "404 Not Found");
            }
        });

        server.start();
        System.out.println("WildTrack Java Backend running at http://localhost:8080");
    }

    private static void saveBackupFile() {
        try (PrintWriter out = new PrintWriter(new FileWriter("sightings_log.txt", StandardCharsets.UTF_8))) {
            for (Sighting s : sightings) out.println(s.toJson());
        } catch (IOException e) {
            System.err.println("Log save warning: " + e.getMessage());
        }
    }

    private static Map<String, String> parseFormBody(HttpExchange exchange) throws IOException {
        String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        Map<String, String> map = new HashMap<>();
        for (String pair : body.split("&")) {
            String[] kv = pair.split("=", 2);
            if (kv.length == 2) {
                map.put(URLDecoder.decode(kv[0], StandardCharsets.UTF_8),
                        URLDecoder.decode(kv[1], StandardCharsets.UTF_8));
            }
        }
        return map;
    }

    private static void sendResponse(HttpExchange ex, int code, String type, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", type + "; charset=UTF-8");
        ex.sendResponseHeaders(code, bytes.length);
        try (OutputStream os = ex.getResponseBody()) { os.write(bytes); }
    }
}