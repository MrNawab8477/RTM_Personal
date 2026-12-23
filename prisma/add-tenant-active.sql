ALTER TABLE [dbo].[Tenant]
ADD [active] BIT NOT NULL CONSTRAINT [Tenant_active_df] DEFAULT 1;
