import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/interfaces/user.interface';
import { CreateFormFieldDto } from './dto/create-form-field.dto';
import { CreateFormDto } from './dto/create-form.dto';
import { parseSubmission } from './dto/submit-form.dto';
import { UpdateFormFieldDto } from './dto/update-form-field.dto';
import { UpdateFormDto } from './dto/update-form.dto';
import { FormsService } from './forms.service';

@Controller('forms')
export class FormsController {
  constructor(private readonly formsService: FormsService) {}

  // --- Public routes --------------------------------------------------------

  @Get('submissions/:id')
  getSubmission(@Param('id') id: string) {
    return this.formsService.getPublicSubmission(id);
  }

  @Get(':id/public')
  getPublicForm(@Param('id') id: string) {
    return this.formsService.getPublicForm(id);
  }

  @Post(':id/submit')
  submitForm(@Param('id') id: string, @Body() body: unknown) {
    return this.formsService.submitPublicForm(id, parseSubmission(body));
  }

  // --- Owner routes ---------------------------------------------------------

  @Post()
  @UseGuards(JwtAuthGuard)
  createForm(
    @Body() createFormDto: CreateFormDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.formsService.createForm(createFormDto, user.sub);
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  getAllForms(@CurrentUser() user: AuthenticatedUser) {
    return this.formsService.getAllForms(user.sub);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  getForm(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.formsService.getForm(id, user.sub);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  updateForm(
    @Param('id') id: string,
    @Body() updateFormDto: UpdateFormDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.formsService.updateForm(id, updateFormDto, user.sub);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard)
  deleteForm(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.formsService.deleteForm(id, user.sub);
  }

  @Get(':id/with-fields')
  @UseGuards(JwtAuthGuard)
  getFormWithFields(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.formsService.getFormWithFields(id, user.sub);
  }

  @Get(':id/fields')
  @UseGuards(JwtAuthGuard)
  getFormFields(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.formsService.getFormFields(id, user.sub);
  }

  @Post(':id/fields')
  @UseGuards(JwtAuthGuard)
  addFieldToForm(
    @Param('id') id: string,
    @Body() createFieldDto: CreateFormFieldDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.formsService.addFieldToForm(id, createFieldDto, user.sub);
  }

  @Patch(':id/fields/:fieldId')
  @UseGuards(JwtAuthGuard)
  updateField(
    @Param('id') id: string,
    @Param('fieldId') fieldId: string,
    @Body() updateFieldDto: UpdateFormFieldDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.formsService.updateField(id, fieldId, updateFieldDto, user.sub);
  }

  @Delete(':id/fields/:fieldId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard)
  deleteField(
    @Param('id') id: string,
    @Param('fieldId') fieldId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.formsService.deleteField(id, fieldId, user.sub);
  }

  @Get(':id/submissions')
  @UseGuards(JwtAuthGuard)
  getFormSubmissions(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.formsService.getFormSubmissions(id, user.sub);
  }
}
