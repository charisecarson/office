<?php
/**
 * Страница-инструмент проекта: вкладка в ряду «Задачи», «Канбан», «Информация», на всю ширину, правая колонка проекта (parts/project-side) та же, что у задач, канбана и информации.
 * Своё содержимое страница выводит шаблоном templates/tools/{key}.php, строку фильтров дополняет tools/{key}-filters.php
 * (если есть). Скрипт страницы — src/js/tools/{key}.js, начальные значения — JSON в #tool-data (не выполняется: CSP).
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_project = $args['data']['project'];
$office_key     = (string) $args['data']['tool'];
$office_type    = (string) ( $args['data']['tool_type'] ?? Office\Core\Tools::type_of( $office_key ) ?? $office_key );
$office_pid     = (int) $office_project['id'];
$office_filters = OFFICE_APP_DIR . '/templates/tools/' . $office_type . '-filters.php';
?>
<main class="main" id="main" data-tool-page="<?php echo esc_attr( $office_key ); ?>" data-tool-type="<?php echo esc_attr( $office_type ); ?>" data-project="<?php echo (int) $office_pid; ?>" data-import-max="<?php echo (int) ( Office\Core\Tools::page( $office_key )?->import_max() ?? Office\Core\Tools::IMPORT_MAX ); ?>">

		<?php
		office_view(
			'parts/project-head',
			array(
				'project' => $office_project,
				'tab'     => 'tool:' . $office_key,
				'tasks'   => 0,
				'dirs'    => 0,
				'filters' => static function () use ( $office_type, $office_filters, $args ): void {
					if ( is_readable( $office_filters ) ) {
						office_view( 'tools/' . $office_type . '-filters', $args['data'] );
					}
					?>
					<div class="filters__end">
						<?php if ( 'wall' === $office_type ) : ?>
						<button class="sbtn iobtn" type="button" data-wl-settings><?php echo office_icon( 'settings', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Поля и фильтры</button>
						<?php elseif ( 'goal-path' === $office_type ) : ?>
						<button class="sbtn iobtn" type="button" aria-haspopup="dialog" data-gp-settings><?php echo office_icon( 'settings', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Настройки</button>
						<?php elseif ( 'workouts' === $office_type ) : ?>
						<button class="sbtn iobtn" type="button" aria-haspopup="dialog" data-wk-settings><?php echo office_icon( 'settings', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Настройки</button>
						<?php elseif ( 'promo' === $office_type ) : ?>
						<button class="sbtn iobtn" type="button" aria-haspopup="dialog" data-pm-settings><?php echo office_icon( 'settings', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Настройки</button>
						<?php elseif ( 'concepts' === $office_type ) : ?>
						<button class="sbtn iobtn" type="button" aria-haspopup="dialog" data-cp-settings><?php echo office_icon( 'settings', 'icon--sm' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>Настройки</button>
						<?php endif; ?>
						<?php office_io_button( 'tool' ); ?>
					</div>
					<?php
				},
			)
		);
		?>

		<script type="application/json" id="tool-data"><?php echo wp_json_encode( $args['data']['values'], JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></script>

		<section class="tpage" aria-label="<?php echo esc_attr( (string) $args['data']['title'] ); ?>">
			<?php office_view( 'tools/' . $office_type, $args['data'] ); ?>
		</section>
</main>

<?php
office_view(
	'parts/project-side',
	array(
		'project_id' => $office_pid,
		'screen'     => 'board',
		'blocks'     => $office_project['blocks'] ?? array(),
	)
);
?>
