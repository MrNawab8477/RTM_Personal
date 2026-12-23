BEGIN TRY
  BEGIN TRAN;
  IF EXISTS (SELECT 1 FROM [dbo].[Lease] GROUP BY [tenantId] HAVING COUNT(DISTINCT [dueDay]) > 1)
    THROW 50001, 'A tenant has leases with different due days. Resolve these before applying this migration.', 1;
  ALTER TABLE [dbo].[Tenant] ADD [dueDay] INT NULL;
  EXEC sys.sp_executesql N'
    UPDATE t SET [dueDay] = l.[dueDay]
    FROM [dbo].[Tenant] t
    INNER JOIN (SELECT [tenantId], MIN([dueDay]) AS [dueDay] FROM [dbo].[Lease] GROUP BY [tenantId]) l
      ON l.[tenantId] = t.[id]';
  COMMIT TRAN;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRAN;
  THROW;
END CATCH;
