package com.authgebra.client;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class C2ChecksumProtocolTest {
    private static final String HEX64 = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    private static final String CANONICAL = "c2:" + HEX64;
    private static final UUID POLICY = UUID.fromString("00000000-0000-4000-8000-000000000001");

    private static String envelope(String checksum) {
        return "{\"data\":{\"acknowledgement\":{\"binding\":{\"baseline_generation\":0,\"content_digest\":\"example\",\"evaluated\":0,\"mode\":\"example\",\"policy_id\":\"00000000-0000-4000-8000-000000000001\",\"risk_fingerprint\":\"example\",\"version_id\":\"00000000-0000-4000-8000-000000000001\"},\"expires_at\":\"example\",\"issued_at\":\"example\"},\"affected_resources\":0,\"affected_subjects\":0,\"baseline\":{\"checksum\":\""
                + checksum
                + "\",\"generation\":0,\"revision\":0},\"candidate\":{\"code\":\"example\",\"content_digest\":\"example\",\"draft_version\":0,\"effect\":\"example\",\"policy_id\":\"00000000-0000-4000-8000-000000000001\",\"version_id\":\"00000000-0000-4000-8000-000000000001\"},\"differences\":{\"allow_to_deny\":0,\"deny_to_allow\":0,\"unchanged_allow\":0,\"unchanged_deny\":0},\"evaluated_at\":\"example\",\"mode\":{\"kind\":\"example\",\"sample_size\":0,\"stride\":0,\"universe\":0},\"query_shape\":\"example\",\"risk\":{\"fingerprint\":\"example\",\"high_risk\":false,\"reasons\":[]},\"samples\":[],\"samples_truncated\":false,\"touches_sensitive_permission\":false},\"meta\":{\"authz_revision\":0,\"snapshot_generation\":0}}";
    }

    private static AuthgebraClient client(String baseUrl) {
        return AuthgebraClient.create(Config.builder()
                .baseUrl(baseUrl)
                .tokenProvider(TokenProvider.fixed("tok-SECRET-must-never-leak-0123456789"))
                .requestTimeout(Duration.ofSeconds(5))
                .build());
    }

    @Test
    void impactPreviewHttpRejectsNonC2Checksum() throws Exception {
        for (String checksum : List.of("", HEX64, "v2:" + HEX64, "c2:" + HEX64.toUpperCase(), "c2:" + HEX64.substring(0, 63))) {
            try (var server = new TestServers.Http((n, r) -> TestServers.Reply.json(200, envelope(checksum)))) {
                var ex = assertThrows(ProtocolException.class,
                        () -> client(server.baseUrl()).admin().policies().impactPreview(POLICY));
                assertEquals(ProtocolException.MALFORMED_SUCCESS_BODY, ex.error());
            }
        }
    }

    @Test
    void impactPreviewHttpAcceptsCanonicalC2Checksum() throws Exception {
        try (var server = new TestServers.Http((n, r) -> TestServers.Reply.json(200, envelope(CANONICAL)))) {
            var result = client(server.baseUrl()).admin().policies().impactPreview(POLICY);
            assertEquals(CANONICAL, result.data().baseline().checksum());
        }
    }
}
