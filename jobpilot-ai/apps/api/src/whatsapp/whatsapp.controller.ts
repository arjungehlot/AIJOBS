import { BadRequestException, Body, Controller, Get, Post } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { WaWebError, WaWebService } from './wa-web.service';
import { SendJobDto, WhatsappService } from './whatsapp.service';

@Controller('whatsapp')
export class WhatsappController {
  constructor(private readonly svc: WhatsappService, private readonly web: WaWebService) {}
  @Get('status') status(@CurrentUser() u: AuthUser) { return this.svc.status(u.id); }
  /** QR linking: connect starts a session, link is polled for the QR image and the result. */
  @Post('connect') async connect(@CurrentUser() u: AuthUser) {
    try { return await this.web.connect(u.id); } catch (e) { if (e instanceof WaWebError) throw new BadRequestException(e.message); throw e; }
  }
  @Get('link') link(@CurrentUser() u: AuthUser) { return this.web.link(u.id); }
  @Post('logout') logout(@CurrentUser() u: AuthUser) { return this.web.logout(u.id); }
  @Get('check') check() { return this.svc.check().catch((e: any) => ({ ok: false, message: String(e?.message ?? e) })); }
  @Post('send-job') sendJob(@CurrentUser() u: AuthUser, @Body(new ZodPipe(SendJobDto)) d: any) { return this.svc.sendForJob(u.id, d); }
}
