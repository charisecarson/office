<?php
/**
 * Правая колонка проекта, только команде: «Сбор материалов» и «Оплаты по этапам» (шаг 9.5). Строки рисует скрипт из
 * состояния блока в `data-state`; заголовок с итогами выводится сразу. Выключенный в настройках проекта блок стоит скрытым
 * (`hidden`), чтобы флажок в окне настроек показывал его без перезагрузки (DECISIONS № 579).
 *
 * @package Office\App
 *
 * @var array{project_id:int,blocks?:array<string,bool>} $args Параметры.
 */

defined( 'ABSPATH' ) || exit;

$office_materials = Office\Core\Materials::for_project( (int) $args['project_id'] );
$office_payments  = Office\Core\Payments::for_project( (int) $args['project_id'] );
$office_hide      = static fn( string $key ): string => empty( $args['blocks'][ $key ] ) ? ' hidden' : '';
$office_rub       = static fn( int $amount ): string => number_format( $amount, 0, '', ' ' ) . ' ₽';
?>
<section class="block block--col info-card" data-side-block="materials"<?php echo $office_hide( 'materials' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?> data-materials data-state="<?php echo esc_attr( (string) wp_json_encode( $office_materials ) ); ?>" aria-labelledby="mat-title">
	<div class="block__head">
		<h2 class="section-title" id="mat-title">Сбор материалов</h2>
		<span class="block__meta" data-count><?php echo esc_html( $office_materials['total'] ? sprintf( '%d из %d получено', $office_materials['received'], $office_materials['total'] ) : '' ); ?></span>
		<button class="icon-btn icon-btn--sm" type="button" data-add aria-label="Добавить пункт в сбор материалов" title="Добавить пункт"><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
	</div>
	<ul class="info__list" data-list></ul>
	<p class="block-empty" data-empty<?php echo $office_materials['items'] ? ' hidden' : ''; ?>>Пока ничего не ждём. Добавь, что нужно получить от клиента: тексты, логотип, доступы.</p>
</section>

<section class="block block--col info-card" data-side-block="payments"<?php echo $office_hide( 'payments' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?> data-payments data-state="<?php echo esc_attr( (string) wp_json_encode( $office_payments ) ); ?>" aria-labelledby="pay-title">
	<div class="block__head">
		<h2 class="section-title" id="pay-title">Оплаты по этапам</h2>
		<button class="icon-btn icon-btn--sm" type="button" data-add aria-label="Добавить этап оплаты" title="Добавить этап"><?php echo office_icon( 'plus', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></button>
	</div>
	<div class="info__sum" data-sum<?php echo $office_payments['items'] ? '' : ' hidden'; ?>>
		<p class="info__sumt">Получено <b data-received><?php echo esc_html( $office_rub( $office_payments['received'] ) ); ?></b> из <span data-total><?php echo esc_html( $office_rub( $office_payments['total'] ) ); ?></span></p>
		<span class="sect__bar info__bar" aria-hidden="true"><span class="sect__fill" data-fill></span></span>
	</div>
	<ul class="info__list" data-list></ul>
	<p class="block-empty" data-empty<?php echo $office_payments['items'] ? ' hidden' : ''; ?>>Этапов оплаты нет. Добавь предоплату и остальные этапы: название, сумму и срок.</p>
</section>
