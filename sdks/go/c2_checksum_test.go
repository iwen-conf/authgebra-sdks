package authgebra

import (
	"context"
	"errors"
	"strings"
	"testing"
)

const (
	c2Hex64          = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	c2CanonicalRoot  = "c2:" + c2Hex64
	c2ImpactPolicyID = "00000000-0000-4000-8000-000000000001"
)

func impactPreviewEnvelope(checksum string) string {
	const body = `{"data":{"acknowledgement":{"binding":{"baseline_generation":0,"content_digest":"example","evaluated":0,"mode":"example","policy_id":"00000000-0000-4000-8000-000000000001","risk_fingerprint":"example","version_id":"00000000-0000-4000-8000-000000000001"},"expires_at":"example","issued_at":"example"},"affected_resources":0,"affected_subjects":0,"baseline":{"checksum":"CHECKSUM","generation":0,"revision":0},"candidate":{"code":"example","content_digest":"example","draft_version":0,"effect":"example","policy_id":"00000000-0000-4000-8000-000000000001","version_id":"00000000-0000-4000-8000-000000000001"},"differences":{"allow_to_deny":0,"deny_to_allow":0,"unchanged_allow":0,"unchanged_deny":0},"evaluated_at":"example","mode":{"kind":"example","sample_size":0,"stride":0,"universe":0},"query_shape":"example","risk":{"fingerprint":"example","high_risk":false,"reasons":[]},"samples":[],"samples_truncated":false,"touches_sensitive_permission":false},"meta":{"authz_revision":0,"snapshot_generation":0}}`
	return strings.Replace(body, "CHECKSUM", checksum, 1)
}

func TestImpactPreviewHTTPRejectsNonC2Checksum(t *testing.T) {
	t.Parallel()
	for _, checksum := range []string{"", c2Hex64, "v2:" + c2Hex64, "c2:" + strings.ToUpper(c2Hex64), "c2:" + c2Hex64[:63]} {
		t.Run(checksum, func(t *testing.T) {
			t.Parallel()
			c, _, _ := newTestClient(t, respond(200, nil, impactPreviewEnvelope(checksum)), nil)
			_, err := c.Admin.Policies.ImpactPreview(context.Background(), c2ImpactPolicyID)
			var protocol *ProtocolError
			if !errors.As(err, &protocol) || protocol.Kind != ProtocolMalformedSuccessBody {
				t.Fatalf("checksum %q: expected malformed_success_body, got %v", checksum, err)
			}
		})
	}
}

func TestImpactPreviewHTTPAcceptsCanonicalC2Checksum(t *testing.T) {
	t.Parallel()
	c, _, _ := newTestClient(t, respond(200, nil, impactPreviewEnvelope(c2CanonicalRoot)), nil)
	got, err := c.Admin.Policies.ImpactPreview(context.Background(), c2ImpactPolicyID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Data.Baseline.Checksum != c2CanonicalRoot {
		t.Fatalf("checksum = %q", got.Data.Baseline.Checksum)
	}
}
