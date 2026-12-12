<?php
/**
 * Шаблон вкладки «Из Google»: встроенный документ, таблица или презентация во всю область вкладки.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Данные экрана инструмента.
 */

defined( 'ABSPATH' ) || exit;

$office_vals = (array) ( $args['values']['values'] ?? array() );
$office_url  = (string) ( $office_vals['cfg.url'] ?? '' );
$office_mode = 'edit' === ( $office_vals['cfg.mode'] ?? 'preview' ) ? 'edit' : 'preview';
?>
<div class="gpage" data-gpage data-mode="<?php echo esc_attr( $office_mode ); ?>">
	<div class="gpage__empty" data-gpage-empty<?php echo '' !== $office_url ? ' hidden' : ''; ?>>
		<div class="gpage__empty-card">
			<?php echo office_icon( 'doc', 'icon--lg' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			<h2 class="gpage__empty-title">Подключи Google Документ, Таблицу или Презентацию</h2>
			<p class="gpage__empty-desc">Вставь обычную ссылку <code>docs.google.com/...</code> — файл откроется прямо здесь во всю область вкладки. Доступ к файлу регулируется в Google.</p>
			<button class="btn btn--primary" type="button" data-gpage-set-url>Вставить ссылку Google</button>
		</div>
	</div>
	<div class="gpage__stage" data-gpage-stage<?php echo '' === $office_url ? ' hidden' : ''; ?>></div>
</div>
