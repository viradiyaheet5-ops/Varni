import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const META_API_VERSION = "v18.0";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Authentication required." }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Invalid authentication." }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const action = body.action as string;

    if (action === "check_config") {
      return new Response(JSON.stringify({
        configured: {
          WHATSAPP_ACCESS_TOKEN: Boolean(Deno.env.get("WHATSAPP_ACCESS_TOKEN")),
          WHATSAPP_PHONE_NUMBER_ID: Boolean(Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")),
          WHATSAPP_BUSINESS_ID: Boolean(Deno.env.get("WHATSAPP_BUSINESS_ID")),
          WHATSAPP_VERIFY_TOKEN: Boolean(Deno.env.get("WHATSAPP_VERIFY_TOKEN")),
        },
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "send") {
      const { to, templateName, languageCode, components, communicationId } = body as {
        to: string; templateName: string; languageCode: string;
        components?: unknown; communicationId?: string;
      };

      if (!to || !templateName) {
        return new Response(JSON.stringify({ error: "to and templateName are required." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const accessToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
      const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");

      if (!accessToken || !phoneNumberId) {
        return new Response(JSON.stringify({
          error: "WhatsApp Business API is not configured. Add WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID as edge function secrets.",
        }), { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      // Verify opt-in: customer must not be opted out
      if (communicationId) {
        const { data: comm } = await supabase
          .from("communications")
          .select("customer_id, customers(whatsapp_opt_out)")
          .eq("id", communicationId)
          .eq("agent_id", user.id)
          .maybeSingle();

        if (comm) {
          const optedOut = (comm.customers as { whatsapp_opt_out?: boolean })?.whatsapp_opt_out;
          if (optedOut) {
            return new Response(JSON.stringify({ error: "Customer has opted out of WhatsApp messages." }), {
              status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
        }
      }

      const payload: Record<string, unknown> = {
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: templateName,
          language: { code: languageCode || "en" },
        },
      };
      if (components) {
        (payload.template as Record<string, unknown>).components = components;
      }

      const res = await fetch(
        `https://graph.facebook.com/${META_API_VERSION}/${phoneNumberId}/messages`,
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        },
      );

      const respData = await res.json();

      if (!res.ok) {
        // Record failure
        if (communicationId) {
          await supabase.from("communications").update({
            delivery_status: "failed",
            delivery_note: `Meta API error: ${respData.error?.message ?? res.status}`,
          }).eq("id", communicationId);
        }

        return new Response(JSON.stringify({
          error: respData.error?.message ?? `WhatsApp API error (${res.status})`,
        }), { status: res.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const messageId = respData.messages?.[0]?.id;
      const status = respData.messages?.[0]?.message_status ?? "sent";

      // Update communication record
      if (communicationId) {
        await supabase.from("communications").update({
          delivery_status: status === "sent" ? "sent" : "delivered",
          delivery_note: `Meta message ID: ${messageId ?? "unknown"}`,
          status: "contacted",
        }).eq("id", communicationId);
      }

      await supabase.from("audit_logs").insert({
        agent_id: user.id, module: "whatsapp", action: "send",
        entity_type: "communications", entity_id: communicationId ?? null,
        details: { to, templateName, messageId } as unknown as Record<string, never>,
      });

      return new Response(JSON.stringify({
        success: true, messageId, status,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "send_text") {
      // Send a simple text message (requires a template-free approach, used for follow-ups)
      const { to, body: textBody, communicationId } = body as {
        to: string; body: string; communicationId?: string;
      };

      if (!to || !textBody) {
        return new Response(JSON.stringify({ error: "to and body are required." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const accessToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
      const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");

      if (!accessToken || !phoneNumberId) {
        return new Response(JSON.stringify({
          error: "WhatsApp Business API is not configured.",
        }), { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const res = await fetch(
        `https://graph.facebook.com/${META_API_VERSION}/${phoneNumberId}/messages`,
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to,
            type: "text",
            text: { body: textBody },
          }),
        },
      );

      const respData = await res.json();

      if (!res.ok) {
        if (communicationId) {
          await supabase.from("communications").update({
            delivery_status: "failed",
            delivery_note: `Meta API error: ${respData.error?.message ?? res.status}`,
          }).eq("id", communicationId);
        }
        return new Response(JSON.stringify({
          error: respData.error?.message ?? `WhatsApp API error (${res.status})`,
        }), { status: res.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const messageId = respData.messages?.[0]?.id;
      if (communicationId) {
        await supabase.from("communications").update({
          delivery_status: "sent",
          delivery_note: `Meta message ID: ${messageId ?? "unknown"}`,
          status: "contacted",
        }).eq("id", communicationId);
      }

      await supabase.from("audit_logs").insert({
        agent_id: user.id, module: "whatsapp", action: "send_text",
        entity_type: "communications", entity_id: communicationId ?? null,
        details: { to } as unknown as Record<string, never>,
      });

      return new Response(JSON.stringify({ success: true, messageId }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Unknown action." }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Server error.";
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
