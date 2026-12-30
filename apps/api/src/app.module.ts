import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { ConfigModule } from "@nestjs/config";
import { AttachmentsModule } from "./attachments/attachments.module";
import { AuditModule } from "./audit/audit.module";
import { AuthModule } from "./auth/auth.module";
import { BillingModule } from "./billing/billing.module";
import { ChambersModule } from "./chambers/chambers.module";
import { CompanyModule } from "./company/company.module";
import { SubscriptionActiveInterceptor } from "./billing/subscription-active.interceptor";
import { MaintenanceInterceptor } from "./common/maintenance.interceptor";
import { CertificatesModule } from "./certificates/certificates.module";
import { ReportsModule } from "./reports/reports.module";
import { DoctorsModule } from "./doctors/doctors.module";
import { DoctorGroupsModule } from "./doctor-groups/doctor-groups.module";
import { DoctorItemsModule } from "./doctor-items/doctor-items.module";
import { AnatomyModule } from "./anatomy/anatomy.module";
import { AppointmentsModule } from "./appointments/appointments.module";
import { HealthController } from "./health/health.controller";
import { HelperModule } from "./helper/helper.module";
import { LibraryModule } from "./library/library.module";
import { MedicinesModule } from "./medicines/medicines.module";
import { OpsModule } from "./ops/ops.module";
import { OrgModule } from "./org/org.module";
import { NotifyModule } from "./notify/notify.module";
import { PatientsModule } from "./patients/patients.module";
import { PrescriptionsModule } from "./prescriptions/prescriptions.module";
import { PresetsModule } from "./presets/presets.module";
import { PrintProfilesModule } from "./print-profiles/print-profiles.module";
import { PrismaModule } from "./prisma/prisma.module";
import { RealtimeModule } from "./realtime/realtime.module";
import { RedisModule } from "./redis/redis.module";
import { QueueModule } from "./queue/queue.module";
import { LabsModule } from "./labs/labs.module";
import { ReleasesModule } from "./releases/releases.module";
import { SyncModule } from "./sync/sync.module";
import { UsersModule } from "./users/users.module";
import { VisitFeesModule } from "./visit-fees/visit-fees.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    RedisModule,
    RealtimeModule,
    AuthModule,
    UsersModule,
    DoctorsModule,
    DoctorGroupsModule,
    DoctorItemsModule,
    AppointmentsModule,
    AnatomyModule,
    PrintProfilesModule,
    PresetsModule,
    MedicinesModule,
    ChambersModule,
    CompanyModule,
    PatientsModule,
    LabsModule,
    AttachmentsModule,
    CertificatesModule,
    ReportsModule,
    NotifyModule,
    PrescriptionsModule,
    QueueModule,
    AuditModule,
    SyncModule,
    LibraryModule,
    HelperModule,
    OpsModule,
    OrgModule,
    BillingModule,
    ReleasesModule,
    VisitFeesModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: MaintenanceInterceptor },
    { provide: APP_INTERCEPTOR, useClass: SubscriptionActiveInterceptor },
  ],
})
export class AppModule {}

