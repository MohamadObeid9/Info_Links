CREATE TABLE public.checklists (
    id integer NOT NULL GENERATED ALWAYS AS IDENTITY,
    title text NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    display_order integer DEFAULT 0 NOT NULL,
    user_id integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT checklists_pkey PRIMARY KEY (id),
    CONSTRAINT checklists_status_check CHECK (status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])),
    CONSTRAINT checklists_items_is_array_check CHECK (jsonb_typeof(items) = 'array'),
    CONSTRAINT checklists_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL
);

CREATE INDEX checklists_status_display_order_idx ON public.checklists (status, display_order, id);
CREATE INDEX checklists_user_id_created_at_idx ON public.checklists (user_id, created_at DESC);

ALTER TABLE public.checklists ENABLE ROW LEVEL SECURITY;
