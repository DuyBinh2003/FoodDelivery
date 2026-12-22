import { Body, Controller, DefaultValuePipe, Get, HttpCode, Inject, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@/common/decorators/current-user.decorator.js';
import { Roles } from '@/common/decorators/roles.decorator.js';
import { JwtAuthGuard } from '@/common/guards/jwt-auth.guard.js';
import { RolesGuard } from '@/common/guards/roles.guard.js';
import type { JwtPayload } from '@/common/guards/jwt.strategy.js';
import { UserRole } from '@/common/enums/user-role.enum.js';
import { AdminReconciliationAction } from '@/modules/orders/dto/admin-reconciliation-action.dto.js';
import { AdminReconciliationService } from '@/modules/orders/services/admin-reconciliation.service.js';

@Controller('orders/admin/reconciliation')
@UseGuards(JwtAuthGuard,RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminReconciliationController {
  constructor(@Inject(AdminReconciliationService) private readonly service:AdminReconciliationService){}
  @Get()
  list(@Query('state',new DefaultValuePipe('ALL')) state:string,@Query('search',new DefaultValuePipe('')) search:string,
    @Query('page',new DefaultValuePipe(1),ParseIntPipe) page:number){return this.service.list(state,search,page);}
  @Get(':id') detail(@Param('id',ParseUUIDPipe) id:string){return this.service.detail(id);}
  @Post(':id/refresh') @HttpCode(200) refresh(@Param('id',ParseUUIDPipe) id:string){return this.service.refresh(id);}
  @Post(':id/actions') @HttpCode(200) act(@Param('id',ParseUUIDPipe) id:string,@CurrentUser() actor:JwtPayload,
    @Body() cmd:AdminReconciliationAction){return this.service.act(id,actor.id,cmd);}
}
