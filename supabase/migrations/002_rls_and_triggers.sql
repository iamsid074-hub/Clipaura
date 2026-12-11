-- ============================================================================
-- CLIPFORGE — Row Level Security, Triggers, and Storage Policies
-- ============================================================================

-- Updated-at trigger function
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Attach updated_at triggers
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'profiles', 'workspaces', 'workspace_members', 'projects',
        'source_videos', 'processing_jobs', 'transcripts', 'caption_styles',
        'clips', 'clip_edits', 'templates', 'export_jobs', 'thumbnails',
        'subscriptions', 'connected_accounts'
    ]
    LOOP
        EXECUTE format(
            'DROP TRIGGER IF EXISTS set_updated_at ON public.%I;
             CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.%I
             FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();',
            tbl, tbl
        );
    END LOOP;
END $$;

-- Auto-create profile, personal workspace, and free subscription on auth signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
    ws_id UUID := gen_random_uuid();
BEGIN
    INSERT INTO public.profiles (id, email, full_name, avatar_url)
    VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
        NEW.raw_user_meta_data->>'avatar_url'
    )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.workspaces (id, owner_id, name, slug, type)
    VALUES (
        ws_id,
        NEW.id,
        'Personal Studio',
        'personal-' || replace(NEW.id::text, '-', ''),
        'personal'
    );

    INSERT INTO public.workspace_members (workspace_id, user_id, role, status)
    VALUES (ws_id, NEW.id, 'owner', 'active');

    INSERT INTO public.subscriptions (user_id, workspace_id, plan, status)
    VALUES (NEW.id, ws_id, 'free', 'active');

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Helper function: check workspace membership
CREATE OR REPLACE FUNCTION public.is_workspace_member(ws_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.workspace_members
        WHERE workspace_id = ws_id
          AND user_id = auth.uid()
          AND status = 'active'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE;

-- Enable RLS on all 21 tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.source_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processing_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transcripts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transcript_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.detected_moments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caption_styles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clip_edits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.export_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.thumbnails ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.connected_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "profiles_self" ON public.profiles
    FOR ALL USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

CREATE POLICY "workspaces_member_read" ON public.workspaces
    FOR SELECT USING (owner_id = auth.uid() OR public.is_workspace_member(id));
CREATE POLICY "workspaces_owner_write" ON public.workspaces
    FOR ALL USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

CREATE POLICY "workspace_members_access" ON public.workspace_members
    FOR ALL USING (user_id = auth.uid() OR public.is_workspace_member(workspace_id));

CREATE POLICY "projects_workspace_access" ON public.projects
    FOR ALL USING (user_id = auth.uid() OR public.is_workspace_member(workspace_id))
    WITH CHECK (user_id = auth.uid() OR public.is_workspace_member(workspace_id));

CREATE POLICY "source_videos_owner" ON public.source_videos
    FOR ALL USING (user_id = auth.uid() OR EXISTS (
        SELECT 1 FROM public.projects p WHERE p.id = project_id AND public.is_workspace_member(p.workspace_id)
    ));

CREATE POLICY "video_metadata_access" ON public.video_metadata
    FOR ALL USING (EXISTS (
        SELECT 1 FROM public.source_videos sv WHERE sv.id = source_video_id AND sv.user_id = auth.uid()
    ));

CREATE POLICY "processing_jobs_owner" ON public.processing_jobs
    FOR ALL USING (user_id = auth.uid());

CREATE POLICY "transcripts_access" ON public.transcripts
    FOR ALL USING (EXISTS (
        SELECT 1 FROM public.projects p WHERE p.id = project_id AND (p.user_id = auth.uid() OR public.is_workspace_member(p.workspace_id))
    ));

CREATE POLICY "transcript_segments_access" ON public.transcript_segments
    FOR ALL USING (EXISTS (
        SELECT 1 FROM public.transcripts t
        JOIN public.projects p ON p.id = t.project_id
        WHERE t.id = transcript_id AND (p.user_id = auth.uid() OR public.is_workspace_member(p.workspace_id))
    ));

CREATE POLICY "detected_moments_access" ON public.detected_moments
    FOR ALL USING (EXISTS (
        SELECT 1 FROM public.projects p WHERE p.id = project_id AND (p.user_id = auth.uid() OR public.is_workspace_member(p.workspace_id))
    ));

CREATE POLICY "caption_styles_access" ON public.caption_styles
    FOR ALL USING (is_system = TRUE OR user_id = auth.uid() OR (workspace_id IS NOT NULL AND public.is_workspace_member(workspace_id)));

CREATE POLICY "clips_access" ON public.clips
    FOR ALL USING (user_id = auth.uid() OR EXISTS (
        SELECT 1 FROM public.projects p WHERE p.id = project_id AND public.is_workspace_member(p.workspace_id)
    ));

CREATE POLICY "clip_edits_access" ON public.clip_edits
    FOR ALL USING (user_id = auth.uid() OR EXISTS (
        SELECT 1 FROM public.projects p WHERE p.id = project_id AND public.is_workspace_member(p.workspace_id)
    ));

CREATE POLICY "templates_access" ON public.templates
    FOR ALL USING (is_system = TRUE OR user_id = auth.uid() OR (workspace_id IS NOT NULL AND public.is_workspace_member(workspace_id)));

CREATE POLICY "export_jobs_owner" ON public.export_jobs
    FOR ALL USING (user_id = auth.uid());

CREATE POLICY "exports_owner" ON public.exports
    FOR ALL USING (user_id = auth.uid());

CREATE POLICY "thumbnails_owner" ON public.thumbnails
    FOR ALL USING (user_id = auth.uid());

CREATE POLICY "subscriptions_owner" ON public.subscriptions
    FOR ALL USING (user_id = auth.uid());

CREATE POLICY "usage_records_owner" ON public.usage_records
    FOR ALL USING (user_id = auth.uid());

CREATE POLICY "connected_accounts_owner" ON public.connected_accounts
    FOR ALL USING (user_id = auth.uid());

CREATE POLICY "notifications_owner" ON public.notifications
    FOR ALL USING (user_id = auth.uid());

-- Storage bucket creation (for Supabase Storage)
INSERT INTO storage.buckets (id, name, public)
VALUES ('clipforge-media', 'clipforge-media', FALSE)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "clipforge_storage_owner_read" ON storage.objects
    FOR SELECT USING (bucket_id = 'clipforge-media' AND auth.uid()::text = (storage.foldername(name))[1]);

CREATE POLICY "clipforge_storage_owner_write" ON storage.objects
    FOR INSERT WITH CHECK (bucket_id = 'clipforge-media' AND auth.uid()::text = (storage.foldername(name))[1]);

CREATE POLICY "clipforge_storage_owner_delete" ON storage.objects
    FOR DELETE USING (bucket_id = 'clipforge-media' AND auth.uid()::text = (storage.foldername(name))[1]);
