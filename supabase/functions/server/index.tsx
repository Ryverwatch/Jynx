import { Hono } from "npm:hono";
import { cors } from "npm:hono/cors";
import { logger } from "npm:hono/logger";
import { createClient } from "jsr:@supabase/supabase-js@2";
const app = new Hono();

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const jsonError = (c: any, message: string, status = 400) =>
  c.json({ error: message }, status);

const sha256 = async (value: string) => {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

const randomCode = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
};

async function getClient(clientId: string, redirectUri: string) {
  const { data } = await admin
    .from("skool_oauth_clients")
    .select("client_id, name, redirect_uris")
    .eq("client_id", clientId)
    .eq("enabled", true)
    .maybeSingle();
  return data?.redirect_uris?.includes(redirectUri) ? data : null;
}

async function getAuthenticatedUser(c: any) {
  const authorization = c.req.header("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return null;
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: { user } } = await userClient.auth.getUser();
  return user;
}

async function getYouTubeAccessToken() {
  const clientId = Deno.env.get("YOUTUBE_CLIENT_ID");
  const clientSecret = Deno.env.get("YOUTUBE_CLIENT_SECRET");
  const refreshToken = Deno.env.get("YOUTUBE_REFRESH_TOKEN");
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("YouTube uploads are not configured.");
  }
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.access_token) {
    throw new Error("Could not connect to the SKOOLreals YouTube channel.");
  }
  return result.access_token as string;
}

async function getMasterYouTubeChannelId(accessToken: string) {
  const configuredChannelId = Deno.env.get("YOUTUBE_CHANNEL_ID");
  if (configuredChannelId) return configuredChannelId;
  const response = await fetch(
    "https://www.googleapis.com/youtube/v3/channels?part=id&mine=true",
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.items?.[0]?.id) {
    throw new Error("Could not verify the SKOOLreals YouTube channel.");
  }
  return result.items[0].id as string;
}

async function getYouTubeVideo(accessToken: string, videoId: string) {
  const query = new URLSearchParams({
    part: "snippet,status,processingDetails",
    id: videoId,
  });
  const response = await fetch(
    `https://www.googleapis.com/youtube/v3/videos?${query}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Could not verify the uploaded video.");
  return result.items?.[0] ?? null;
}

function youtubeProcessingStatus(video: any): "processing" | "ready" | "failed" {
  const uploadStatus = video?.status?.uploadStatus;
  if (uploadStatus === "processed") return "ready";
  if (uploadStatus === "failed" || uploadStatus === "rejected" || video?.processingDetails?.processingFailureReason) {
    return "failed";
  }
  return "processing";
}

// Enable logger
app.use('*', logger(console.log));

// Enable CORS for all routes and methods
app.use(
  "/*",
  cors({
    origin: "*",
    allowHeaders: ["Content-Type", "Authorization"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    exposeHeaders: ["Content-Length"],
    maxAge: 600,
  }),
);

// Health check endpoint
app.get("/make-server-b603fe12/health", (c) => {
  return c.json({ status: "ok" });
});

app.post("/make-server-b603fe12/account/signup", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const redirectTo = typeof body.redirect_to === "string" ? body.redirect_to : undefined;
  const separator = email.lastIndexOf("@");
  const localPart = separator > 0 ? email.slice(0, separator) : "";
  const domain = separator > 0 ? email.slice(separator + 1) : "";
  const isFhps = domain === "fhps.net" || domain.endsWith(".fhps.net");
  if (!email || separator <= 0 || email.length > 254) {
    return jsonError(c, "Enter a valid email address.");
  }
  if (isFhps && !/\d/.test(localPart)) {
    return jsonError(c, "Enter a valid FHPS email with at least one number before @fhps.net.");
  }
  if (password.length < 8 || password.length > 72) {
    return jsonError(c, "Use a password between 8 and 72 characters.");
  }

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: isFhps,
  });
  if (error) {
    const duplicate = error.message.toLowerCase().includes("already");
    return jsonError(c, duplicate ? "An account with this email already exists." : error.message, 400);
  }
  if (!isFhps) {
    const mailClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: mailError } = await mailClient.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: redirectTo },
    });
    if (mailError) {
      if (data.user) await admin.auth.admin.deleteUser(data.user.id);
      return jsonError(c, "Could not send the verification email. Try again later.", 500);
    }
  }
  return c.json({ created: true, verification_required: !isFhps });
});

app.post("/make-server-b603fe12/account/signin-username", async (c) => {
  c.header("Cache-Control", "no-store");
  const body = await c.req.json().catch(() => ({}));
  const username = typeof body.username === "string"
    ? body.username.trim().toLowerCase().replace(/^@/, "")
    : "";
  const password = typeof body.password === "string" ? body.password : "";
  const invalidCredentials = () => jsonError(c, "Incorrect username or password.", 401);

  if (!/^[a-z0-9_!]{3,20}$/.test(username) || !password || password.length > 72) {
    return invalidCredentials();
  }

  const { data: accountEmail, error: lookupError } = await admin
    .rpc("skool_username_login_email", { p_username: username });
  if (lookupError) {
    console.error("Username sign-in lookup failed:", lookupError.message);
    return jsonError(c, "Username sign-in is not configured. Run the latest SQL setup.", 503);
  }
  if (!accountEmail) return invalidCredentials();

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await authClient.auth.signInWithPassword({
    email: accountEmail,
    password,
  });
  if (error || !data.session) return invalidCredentials();

  return c.json({
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
  });
});

app.post("/make-server-b603fe12/account/fhps-email", async (c) => {
  const authorization = c.req.header("Authorization") ?? "";
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return jsonError(c, "Authentication required.", 401);

  const body = await c.req.json().catch(() => ({}));
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const separator = email.lastIndexOf("@");
  const localPart = separator > 0 ? email.slice(0, separator) : "";
  const domain = separator > 0 ? email.slice(separator + 1) : "";
  const isFhps = domain === "fhps.net" || domain.endsWith(".fhps.net");
  if (!isFhps || !/\d/.test(localPart) || email.length > 254) {
    return jsonError(c, "Enter a valid FHPS email with at least one number before @fhps.net.");
  }

  const { data, error } = await admin.auth.admin.updateUserById(user.id, {
    email,
    email_confirm: true,
  });
  if (error || !data.user) {
    return jsonError(c, error?.message ?? "Could not change this email.", 400);
  }
  return c.json({ email: data.user.email });
});

app.get("/make-server-b603fe12/oauth/client", async (c) => {
  const clientId = c.req.query("client_id") ?? "";
  const redirectUri = c.req.query("redirect_uri") ?? "";
  const client = await getClient(clientId, redirectUri);
  if (!client) return jsonError(c, "This app or callback URL is not registered.", 404);
  return c.json({ name: client.name });
});

app.post("/make-server-b603fe12/oauth/authorize", async (c) => {
  const authorization = c.req.header("Authorization") ?? "";
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return jsonError(c, "Authentication required.", 401);

  const body = await c.req.json().catch(() => ({}));
  const {
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: codeChallengeMethod,
  } = body;
  if (!clientId || !redirectUri || !state || !codeChallenge || codeChallengeMethod !== "S256") {
    return jsonError(c, "Invalid authorization request.");
  }
  const client = await getClient(clientId, redirectUri);
  if (!client) return jsonError(c, "This app or callback URL is not registered.", 403);

  const { data: profile } = await admin
    .from("profiles")
    .select("id")
    .eq("id", user.id)
    .maybeSingle();
  const { data: ban } = await admin
    .from("bans")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!profile || ban) return jsonError(c, "This SKOOLchat account cannot authorize apps.", 403);

  const code = randomCode();
  await admin.from("skool_oauth_codes").delete().lt("expires_at", new Date().toISOString());
  const { error } = await admin.from("skool_oauth_codes").insert({
    code_hash: await sha256(code),
    client_id: clientId,
    user_id: user.id,
    redirect_uri: redirectUri,
    code_challenge: codeChallenge,
  });
  if (error) return jsonError(c, "Could not create an authorization code.", 500);

  const target = new URL(redirectUri);
  target.searchParams.set("code", code);
  target.searchParams.set("state", state);
  return c.json({ redirect_url: target.toString() });
});

app.post("/make-server-b603fe12/oauth/exchange", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const {
    code,
    client_id: clientId,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  } = body;
  if (!code || !clientId || !redirectUri || !codeVerifier) {
    return jsonError(c, "Invalid code exchange request.");
  }
  if (!await getClient(clientId, redirectUri)) {
    return jsonError(c, "This app or callback URL is not registered.", 403);
  }

  const codeHash = await sha256(code);
  const { data: grant } = await admin
    .from("skool_oauth_codes")
    .select("*")
    .eq("code_hash", codeHash)
    .eq("client_id", clientId)
    .eq("redirect_uri", redirectUri)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (!grant) return jsonError(c, "This authorization code is invalid or expired.", 401);

  const verifierDigest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(codeVerifier),
  );
  const calculatedChallenge = btoa(
    String.fromCharCode(...new Uint8Array(verifierDigest)),
  ).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  if (calculatedChallenge !== grant.code_challenge) {
    return jsonError(c, "PKCE verification failed.", 401);
  }

  const { data: consumedGrant, error: consumeError } = await admin
    .from("skool_oauth_codes")
    .delete()
    .eq("code_hash", codeHash)
    .select("code_hash")
    .maybeSingle();
  if (consumeError) return jsonError(c, "Could not consume the authorization code.", 500);
  if (!consumedGrant) return jsonError(c, "This authorization code was already used.", 401);

  const { data: userResult } = await admin.auth.admin.getUserById(grant.user_id);
  const email = userResult.user?.email;
  if (!email) return jsonError(c, "This account cannot be transferred.", 403);

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  if (linkError || !link.properties?.hashed_token) {
    return jsonError(c, "Could not create the destination session.", 500);
  }

  return c.json({
    token_hash: link.properties.hashed_token,
    verification_type: "magiclink",
  });
});

const youtubeVideoTypes = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-m4v",
]);
const youtubeUploadLimit = 512 * 1024 * 1024;

app.post("/make-server-b603fe12/youtube/create-upload", async (c) => {
  const user = await getAuthenticatedUser(c);
  if (!user) return jsonError(c, "Authentication required.", 401);
  const body = await c.req.json().catch(() => ({}));
  const fileName = typeof body.file_name === "string" ? body.file_name.trim().slice(0, 240) : "";
  const contentType = typeof body.content_type === "string" ? body.content_type.toLowerCase() : "";
  const fileSize = Number(body.file_size);
  const caption = typeof body.caption === "string" ? body.caption.trim() : "";
  if (!fileName || !youtubeVideoTypes.has(contentType)) {
    return jsonError(c, "Choose an MP4, WebM, MOV, or M4V video.");
  }
  if (!Number.isSafeInteger(fileSize) || fileSize <= 0 || fileSize > youtubeUploadLimit) {
    return jsonError(c, "Videos must be 512 MB or smaller.");
  }
  if (caption.length > 220) return jsonError(c, "Captions must be 220 characters or shorter.");

  const [{ data: profile }, { data: ban }] = await Promise.all([
    admin.from("profiles").select("id, username").eq("id", user.id).maybeSingle(),
    admin.from("bans").select("user_id").eq("user_id", user.id).maybeSingle(),
  ]);
  if (!profile || ban) return jsonError(c, "This account cannot upload SKOOLreals.", 403);

  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const since = startOfDay.toISOString();
  const [{ count: userUploads }, { count: totalUploads }] = await Promise.all([
    admin.from("youtube_upload_jobs").select("id", { count: "exact", head: true })
      .eq("user_id", user.id).gte("created_at", since),
    admin.from("youtube_upload_jobs").select("id", { count: "exact", head: true })
      .gte("created_at", since),
  ]);
  if ((userUploads ?? 0) >= 2) {
    return jsonError(c, "You have reached the daily SKOOLreals upload limit.", 429);
  }
  if ((totalUploads ?? 0) >= 6) {
    return jsonError(c, "SKOOLreals has reached today's YouTube upload limit.", 429);
  }

  try {
    const accessToken = await getYouTubeAccessToken();
    const cleanCaption = caption.replace(/\s+/g, " ").trim();
    const title = (cleanCaption || `SKOOLreal by @${profile.username}`).slice(0, 100);
    const query = new URLSearchParams({
      uploadType: "resumable",
      part: "snippet,status",
      notifySubscribers: "false",
    });
    const uploadResponse = await fetch(
      `https://www.googleapis.com/upload/youtube/v3/videos?${query}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Length": String(fileSize),
          "X-Upload-Content-Type": contentType,
        },
        body: JSON.stringify({
          snippet: {
            title,
            description: cleanCaption
              ? `${cleanCaption}\n\nUploaded through SKOOLchat by @${profile.username}.`
              : `Uploaded through SKOOLchat by @${profile.username}.`,
            categoryId: "22",
          },
          status: {
            privacyStatus: "unlisted",
            embeddable: true,
            publicStatsViewable: true,
            selfDeclaredMadeForKids: false,
          },
        }),
      },
    );
    const uploadUrl = uploadResponse.headers.get("Location");
    if (!uploadResponse.ok || !uploadUrl) {
      return jsonError(c, "YouTube could not start this upload.", 502);
    }
    const { data: job, error } = await admin.from("youtube_upload_jobs").insert({
      user_id: user.id,
      file_name: fileName,
      content_type: contentType,
      file_size: fileSize,
      caption,
    }).select("id").single();
    if (error || !job) return jsonError(c, "Could not track this upload.", 500);
    return c.json({ job_id: job.id, upload_url: uploadUrl });
  } catch (error) {
    return jsonError(c, error instanceof Error ? error.message : "Could not start this upload.", 502);
  }
});

app.post("/make-server-b603fe12/youtube/complete-upload", async (c) => {
  const user = await getAuthenticatedUser(c);
  if (!user) return jsonError(c, "Authentication required.", 401);
  const body = await c.req.json().catch(() => ({}));
  const jobId = typeof body.job_id === "string" ? body.job_id : "";
  const videoId = typeof body.video_id === "string" && /^[A-Za-z0-9_-]{11}$/.test(body.video_id)
    ? body.video_id
    : "";
  if (!jobId || !videoId) return jsonError(c, "Invalid upload completion request.");

  const { data: job } = await admin.from("youtube_upload_jobs")
    .select("id, user_id, caption, status")
    .eq("id", jobId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!job) return jsonError(c, "Upload job not found.", 404);
  if (job.status === "complete") return jsonError(c, "This upload was already completed.", 409);

  try {
    const accessToken = await getYouTubeAccessToken();
    const [video, masterChannelId] = await Promise.all([
      getYouTubeVideo(accessToken, videoId),
      getMasterYouTubeChannelId(accessToken),
    ]);
    if (!video || video.snippet?.channelId !== masterChannelId || video.status?.privacyStatus !== "unlisted") {
      return jsonError(c, "The uploaded video could not be verified.", 403);
    }
    const { data: profile } = await admin.from("profiles")
      .select("username")
      .eq("id", user.id)
      .single();
    if (!profile) return jsonError(c, "Uploader profile not found.", 404);

    const status = youtubeProcessingStatus(video);
    const { data: real, error: realError } = await admin.from("skool_reals").insert({
      user_id: user.id,
      username: profile.username,
      video_url: `https://www.youtube.com/watch?v=${videoId}`,
      caption: job.caption,
      video_source: "youtube",
      youtube_video_id: videoId,
      processing_status: status,
    }).select("id").single();
    if (realError || !real) return jsonError(c, "Could not publish this SKOOLreal.", 500);
    await admin.from("youtube_upload_jobs").update({
      status: "complete",
      youtube_video_id: videoId,
      completed_at: new Date().toISOString(),
    }).eq("id", job.id);
    return c.json({ real_id: real.id, processing_status: status });
  } catch (error) {
    return jsonError(c, error instanceof Error ? error.message : "Could not finish this upload.", 502);
  }
});

app.get("/make-server-b603fe12/youtube/status/:realId", async (c) => {
  const user = await getAuthenticatedUser(c);
  if (!user) return jsonError(c, "Authentication required.", 401);
  const { data: real } = await admin.from("skool_reals")
    .select("id, youtube_video_id, processing_status")
    .eq("id", c.req.param("realId"))
    .maybeSingle();
  if (!real?.youtube_video_id) return jsonError(c, "YouTube SKOOLreal not found.", 404);
  if (real.processing_status !== "processing") {
    return c.json({ processing_status: real.processing_status });
  }
  try {
    const accessToken = await getYouTubeAccessToken();
    const video = await getYouTubeVideo(accessToken, real.youtube_video_id);
    const status = video ? youtubeProcessingStatus(video) : "failed";
    if (status !== real.processing_status) {
      await admin.from("skool_reals").update({ processing_status: status }).eq("id", real.id);
    }
    return c.json({ processing_status: status });
  } catch (error) {
    return jsonError(c, error instanceof Error ? error.message : "Could not check video processing.", 502);
  }
});

app.delete("/make-server-b603fe12/youtube/real/:realId", async (c) => {
  const user = await getAuthenticatedUser(c);
  if (!user) return jsonError(c, "Authentication required.", 401);
  const [{ data: real }, { data: profile }] = await Promise.all([
    admin.from("skool_reals").select("id, user_id, youtube_video_id")
      .eq("id", c.req.param("realId")).maybeSingle(),
    admin.from("profiles").select("is_admin, is_owner").eq("id", user.id).maybeSingle(),
  ]);
  if (!real?.youtube_video_id) return jsonError(c, "YouTube SKOOLreal not found.", 404);
  if (real.user_id !== user.id && !profile?.is_admin && !profile?.is_owner) {
    return jsonError(c, "You cannot delete this SKOOLreal.", 403);
  }
  try {
    const accessToken = await getYouTubeAccessToken();
    const response = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(real.youtube_video_id)}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!response.ok && response.status !== 404) {
      return jsonError(c, "YouTube could not delete this video.", 502);
    }
    const { error } = await admin.from("skool_reals").delete().eq("id", real.id);
    if (error) return jsonError(c, "Could not remove this SKOOLreal.", 500);
    return c.body(null, 204);
  } catch (error) {
    return jsonError(c, error instanceof Error ? error.message : "Could not delete this video.", 502);
  }
});

Deno.serve(app.fetch);
